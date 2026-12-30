// lib/claims.ts — REST service. Contract (assumed): docs/claims-api-contract.md
import { fetchWithAuth } from './auth';
import { supabase } from './supabase';
import { BACKEND_TYPE_ALIASES, CLAIM_ATTACHMENTS_BUCKET, MESSAGE_MAX_ATTEMPTS, type ClaimType } from './claims.config';
import { MESSAGE_STATUSES, safeStorageFileName, type ListClaimsParams, type ListClaimsResponse, type MessageStatus, type StatusUpdateBody } from './claims.logic';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api';

// Attachment payload we send when creating (our own upload to Storage).
export interface ClaimAttachment {
  fieldKey: 'photos' | 'other_files';
  fileName: string;
  contentType: string;
  size: number;
  storagePath: string;
  uploadedAt: string;
}

// Agent assignment (C2-E7.2): confirmed (backend Swagger).
export interface Agent { id: string; name: string; email?: string; active?: boolean }

// `name` is nullable in the Swagger (AuthorizedAgent).
const named = (a: Agent): Agent => ({ ...a, name: a.name || a.email || 'Unnamed agent' });

export interface ClaimEvent {
  id: string; status: string | null; title: string; note: string | null; internal: boolean; createdAt: string;
  // Filled from `createdByUser` (ARTS only), see normalizeEvent.
  actor?: { firstName?: string; lastName?: string; email?: string } | null;
  assignedAgent?: Agent | null; // confirmed (backend Swagger): set on "Agent assigned" events
}

// Shape returned by the existing backend (GET /claims).
export interface Claim {
  id: string;
  number: string;
  type: ClaimType;
  status: string;
  lossDate: string | null;
  registration: string | null;
  location: string | null;
  reporterName: string;
  reporterEmail: string;
  form: Record<string, string | boolean | null>;
  attachments: { id: string; name: string; sizeLabel: string; mimeType: string; url: string; isPhoto: boolean }[];
  events: ClaimEvent[];
  airline: { id: string; name: string; code: string } | null;
  assignedTo?: Agent | null; // confirmed (backend Swagger): ARTS only
  createdAt: string;
  updatedAt: string;
}

/** Message of the ARTS conversation (GET /claims/:id/messages). */
export interface ConversationMessage {
  id: string;
  /** `inbound` = ARTS agent reply. `outbound` = email from the airline (backend Swagger). */
  direction: string;
  senderEmail: string | null;
  body: string;
  createdAt: string;
  /** null = missing or unknown, the UI shows nothing. */
  status: MessageStatus | null;
}

/** PATCH status answered 409: another user changed the claim first. `currentStatus` is the real one (null if the body had none). */
export class StatusConflictError extends Error {
  constructor(message: string, public currentStatus: string | null) {
    super(message);
    this.name = 'StatusConflictError';
  }
}

export class AssignError extends Error {
  constructor(public code: 'forbidden' | 'inactive' | 'notFound' | 'conflict' | 'unknown', public currentAgent: Agent | null = null) {
    super(`assign failed: ${code}`);
    this.name = 'AssignError';
  }
}

// GET /claims/:id/messages is in the backend Swagger (ClaimMessage). The delivery fields are PROPOSED: not there yet.
export interface ClaimMessage {
  id: string;
  body: string;
  createdAt: string;
  status?: MessageStatus | (string & {}); // an unknown status is shown, never retried
  attempts?: number;
  maxAttempts?: number;
  canRetry?: boolean; // the server decides; absent => canRetryMessage()
  failureReason?: string;
  updatedAt?: string;
  direction?: 'inbound' | 'outbound';
  senderEmail?: string;
}

/**
 * `messageId` is set on `emailFailed`: the message was saved, only the email failed.
 * `current` is set on `notRetryable` when the server sends the message as it is now.
 */
export class MessageError extends Error {
  constructor(
    public code: 'forbidden' | 'validation' | 'emailFailed' | 'notRetryable' | 'network' | 'unknown',
    public messageId: string | null = null,
    public current: ClaimMessage | null = null,
  ) {
    super(`message failed: ${code}`);
    this.name = 'MessageError';
  }
}

// canRetry/failureReason are always set (maybe undefined) so a merge never keeps a stale value.
const normalizeMessage = (m: ClaimMessage): ClaimMessage => ({
  ...m,
  attempts: m.attempts ?? 1,
  maxAttempts: m.maxAttempts ?? MESSAGE_MAX_ATTEMPTS,
  canRetry: typeof m.canRetry === 'boolean' ? m.canRetry : undefined,
  failureReason: m.failureReason || undefined,
});

async function messageRequest(claimId: string, path: string, options?: RequestInit) {
  let response: Response;
  try {
    response = await fetchWithAuth(`${API_URL}/claims/${encodeURIComponent(claimId)}/messages${path}`, options);
  } catch {
    throw new MessageError('network');
  }
  const json = await response.json().catch(() => null);
  if (response.status === 403 || response.status === 404) throw new MessageError('forbidden');
  if (response.status === 400 || response.status === 422) throw new MessageError('validation');
  if (response.status === 409) {
    const current = json?.data?.id ? normalizeMessage(json.data) : null;
    throw new MessageError('notRetryable', current?.id ?? null, current);
  }
  return { ok: response.ok, data: json?.data };
}

// PROPOSED: a failed email answers 502 (or 200 when the same key is replayed) with data { id, status: 'failed' }.
async function saveMessage(claimId: string, path: string, options: RequestInit): Promise<ClaimMessage> {
  const { ok, data } = await messageRequest(claimId, path, options);
  if (data?.id && data.status === 'failed') throw new MessageError('emailFailed', data.id);
  if (!ok || !data?.id) throw new MessageError('unknown');
  return normalizeMessage(data);
}

async function fail(response: Response, fallback: string): Promise<never> {
  const error = await response.json().catch(() => ({}));
  // The backend sends `{ success: false, error }`; `message` is kept for other error shapes.
  throw new Error((typeof error.error === 'string' && error.error) || error.message || fallback);
}

function conflictStatus(body: { currentStatus?: unknown; data?: { currentStatus?: unknown; status?: unknown } } | null): string | null {
  const candidates = [body?.currentStatus, body?.data?.currentStatus, body?.data?.status];
  const found = candidates.find((v) => typeof v === 'string');
  return typeof found === 'string' ? found : null;
}

// Airline users only get `visibleStatus`; `status` is "Returned to ARTS only" (backend Swagger). Its codes are
// snake_case and not all documented: `received` and `in_review` are, the rest is assumed to follow ClaimStatus.
type Visible = { code?: string } | null | undefined;
const fromVisible = (v: Visible): string | null => {
  if (!v?.code) return null;
  return v.code === 'received' ? 'open' : v.code.replace(/_(\w)/g, (_, c: string) => c.toUpperCase());
};

// Backend sends 'majorLoss'; the rest of the module uses 'major_loss'.
/**
 * History reads `status`, `note`, `internal` and `actor`. The backend may send those as
 * `toStatus`, `internalNote.body` and `createdByUser`. An existing `note` wins over the internal note.
 */
type BackendEvent = ClaimEvent & {
  toStatus?: string | null;
  internalNote?: { body?: unknown } | null;
  createdByUser?: { firstName?: string; lastName?: string; email?: string } | null;
};
const normalizeEvent = (e: BackendEvent): ClaimEvent => {
  const { internalNote, ...event } = e;
  const body = typeof internalNote?.body === 'string' && internalNote.body ? internalNote.body : null;
  return {
    ...event,
    status: event.status ?? e.toStatus ?? null,
    note: event.note ?? body,
    internal: Boolean(event.internal) || body !== null,
    actor: event.actor ?? e.createdByUser ?? null,
  };
};
const normalize = (c: Claim): Claim => ({
  ...c,
  status: c.status ?? fromVisible((c as Claim & { visibleStatus?: Visible }).visibleStatus) ?? 'unknown',
  type: BACKEND_TYPE_ALIASES[c.type as string] ?? c.type,
  events: (c.events ?? []).map((event) => normalizeEvent(event as BackendEvent)),
  assignedTo: c.assignedTo && named(c.assignedTo),
});

/** Oldest first; same instant -> by id, so the order never jumps between refreshes. */
const sortMessages = (messages: ConversationMessage[]) =>
  [...messages].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt) || a.id.localeCompare(b.id));

const MESSAGES_PAGE_SIZE = 50; // the backend maximum

export const claimsService = {
  /**
   * GET /claims (backend Swagger): server-side filters + paging. Airline users only get their airline;
   * `airlineId` is honoured for SUPER_ADMIN only. `dateFrom`/`dateTo` filter the incident date.
   */
  async list(params: ListClaimsParams, signal?: AbortSignal): Promise<ListClaimsResponse<Claim>> {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') qs.set(k, String(v));
    const response = await fetchWithAuth(`${API_URL}/claims?${qs}`, { signal });
    if (!response.ok) await fail(response, 'Failed to fetch claims');
    const body = (await response.json()) as ListClaimsResponse<Claim>;
    return { ...body, data: body.data.map(normalize) };
  },

  /** GET /claims/:id. Server-scoped: a claim of another airline comes back as 403/404, which we treat as "not found". */
  async getById(id: string): Promise<Claim | null> {
    const response = await fetchWithAuth(`${API_URL}/claims/${encodeURIComponent(id)}`);
    if (response.status === 404 || response.status === 403) return null;
    if (!response.ok) await fail(response, 'Failed to fetch claim');
    return normalize((await response.json()).data);
  },

  /**
   * GET /claims/:id/messages: the whole conversation, oldest first. The backend pages it newest first, so every page is
   * read. A page that cannot be read fails the whole load: half a conversation must not look complete.
   * The backend marks the conversation as read for the current user.
   */
  async getMessages(id: string): Promise<ConversationMessage[]> {
    const messages = new Map<string, ConversationMessage>(); // by id: a message is never shown twice
    const cursors = new Set<string>();
    let before: string | null = null;
    do {
      const qs = new URLSearchParams({ limit: String(MESSAGES_PAGE_SIZE) });
      if (before) qs.set('before', before);
      const response = await fetchWithAuth(`${API_URL}/claims/${encodeURIComponent(id)}/messages?${qs}`);
      if (!response.ok) await fail(response, 'Failed to fetch messages');
      const { data, hasMore, nextCursor } = await response.json();
      if (!Array.isArray(data)) throw new Error('Unexpected messages response');
      for (const m of data) {
        messages.set(m.id, {
          id: m.id,
          direction: m.direction,
          senderEmail: m.senderEmail ?? null,
          body: m.body ?? '',
          createdAt: m.createdAt,
          status: MESSAGE_STATUSES.find((s) => s === m.status) ?? null,
        });
      }
      // A missing or repeated cursor would lose messages or loop forever.
      if (hasMore && (!nextCursor || cursors.has(nextCursor))) throw new Error('Unexpected messages response');
      before = hasMore ? nextCursor : null;
      if (before) cursors.add(before);
    } while (before);
    return sortMessages([...messages.values()]);
  },

  /**
   * PATCH /claims/:id/status { status, expectedStatus, note } (backend Swagger; SUPER_ADMIN only, enforced server-side).
   * `expectedStatus` must be the status we last read: otherwise the backend answers 409 with the real `currentStatus`
   * (thrown here as StatusConflictError). The note is always internal. Returns the saved status, or null if the response has none.
   */
  async updateStatus(id: string, body: StatusUpdateBody): Promise<string | null> {
    const response = await fetchWithAuth(`${API_URL}/claims/${encodeURIComponent(id)}/status`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    });
    if (response.status === 409) {
      const err = await response.json().catch(() => ({}));
      const message = typeof err.message === 'string' && err.message ? err.message : 'The claim status was changed by someone else';
      throw new StatusConflictError(message, conflictStatus(err));
    }
    if (!response.ok) await fail(response, 'Failed to update claim status');
    const json = await response.json().catch(() => null);
    return typeof json?.data?.status === 'string' ? json.data.status : null;
  },

  /**
   * GET /claims/agents?active=true (ARTS only): confirmed (backend Swagger). The envelope
   * { success, data: [{ id, email, name, active }], count } is not in the Swagger (seen against the real server).
   */
  async listAgents(): Promise<Agent[]> {
    const response = await fetchWithAuth(`${API_URL}/claims/agents?active=true`);
    if (!response.ok) await fail(response, 'Failed to fetch agents');
    const { data } = await response.json();
    return (data as Agent[]).filter((a) => a.active === true).map(named);
  },

  /**
   * PATCH /claims/:id/agent { agentId, expectedAgentId } (ARTS only): confirmed (backend Swagger). A retry sends the same body: if the
   * first try was saved, `expectedAgentId` is stale and the server answers 409 naming that same agent, which is success. Returns the saved agent, or null if absent
   * (200 is `{ success, message, data: Claim }`, seen on the real server).
   */
  async assignAgent(id: string, body: { agentId: string; expectedAgentId: string | null }): Promise<Agent | null> {
    const response = await fetchWithAuth(`${API_URL}/claims/${encodeURIComponent(id)}/agent`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    });
    const json = await response.json().catch(() => null);
    if (response.ok) return json?.data?.assignedTo ? named(json.data.assignedTo) : null;
    if (response.status === 403) throw new AssignError('forbidden');
    if (response.status === 409) {
      const current = json?.currentAgent ? named(json.currentAgent) : null;
      if (current?.id === body.agentId) return current;
      throw new AssignError('conflict', current);
    }
    if (response.status === 422 && json?.code === 'AGENT_INACTIVE') throw new AssignError('inactive');
    if (response.status === 422 && json?.code === 'AGENT_NOT_FOUND') throw new AssignError('notFound');
    throw new AssignError('unknown');
  },

  /** PROPOSED: POST /claims/:id/messages. Reuse `idempotencyKey` on retry so the server never creates two messages. */
  sendMessage(claimId: string, body: string, idempotencyKey: string): Promise<ClaimMessage> {
    return saveMessage(claimId, '', { method: 'POST', headers: { 'Idempotency-Key': idempotencyKey }, body: JSON.stringify({ body }) });
  },

  /** PROPOSED: POST /claims/:id/messages/:messageId/retry (failed messages only; 409 => `notRetryable`). */
  retryMessage(claimId: string, messageId: string): Promise<ClaimMessage> {
    return saveMessage(claimId, `/${encodeURIComponent(messageId)}/retry`, { method: 'POST' });
  },

  /** GET /claims/:id/messages (backend Swagger). Envelope `{ success, data: [], count }` as seen on the real server. */
  async listMessages(claimId: string): Promise<ClaimMessage[]> {
    const { ok, data } = await messageRequest(claimId, '');
    if (!ok || !Array.isArray(data)) throw new MessageError('unknown');
    return data.map(normalizeMessage);
  },

  /**
   * GET /claims/:id/attachments/:attachmentId/url — a short-lived signed download URL. Call it on every
   * download click and never store or render the result: it expires. The response shape is not in the
   * Swagger, so `data.url`, `data.signedUrl` and top-level `url` are accepted (confirm against the backend).
   */
  async getAttachmentUrl(claimId: string, attachmentId: string): Promise<string> {
    const response = await fetchWithAuth(
      `${API_URL}/claims/${encodeURIComponent(claimId)}/attachments/${encodeURIComponent(attachmentId)}/url`,
    );
    if (!response.ok) await fail(response, 'Failed to get download link');
    const json = await response.json().catch(() => null);
    const url = [json?.data?.url, json?.data?.signedUrl, json?.url].find((u) => typeof u === 'string' && u);
    if (!url) throw new Error('Download link unavailable');
    return url;
  },

  // NOT CONNECTED: create/uploadAttachments are not called while CLAIMS_SUBMIT_ENABLED is false,
  // and their payload format is a placeholder, not the existing backend's format.
  /** `idempotencyKey` must be reused on retry so the server never creates two claims. */
  async create(
    payload: { type: ClaimType; data: Record<string, string | number>; attachments: ClaimAttachment[] },
    idempotencyKey: string,
  ): Promise<Claim> {
    const response = await fetchWithAuth(`${API_URL}/claims`, {
      method: 'POST',
      headers: { 'Idempotency-Key': idempotencyKey },
      body: JSON.stringify(payload),
    });
    if (!response.ok) await fail(response, 'Failed to submit claim');
    return (await response.json()).data;
  },

  /**
   * Uploads files at submit time. Paths are deterministic per (requestId, field, index) and upsert,
   * so a retry overwrites instead of duplicating. If an upload fails midway, files already uploaded
   * in this call are removed (no orphans).
   */
  async uploadAttachments(
    files: Record<'photos' | 'other_files', File[]>,
    requestId: string,
    onProgress?: (done: number, total: number) => void,
  ): Promise<ClaimAttachment[]> {
    const jobs = (Object.entries(files) as ['photos' | 'other_files', File[]][]).flatMap(([fieldKey, list]) =>
      list.map((file, i) => ({ fieldKey, file, path: `${requestId}/${fieldKey}/${i}-${safeStorageFileName(file.name)}` })),
    );
    const uploaded: string[] = [];
    const result: ClaimAttachment[] = [];
    onProgress?.(0, jobs.length);
    try {
      for (const { fieldKey, file, path } of jobs) {
        const { error } = await supabase.storage.from(CLAIM_ATTACHMENTS_BUCKET).upload(path, file, { upsert: true, contentType: file.type || undefined });
        if (error) throw new Error(`Failed to upload ${file.name}: ${error.message}`);
        uploaded.push(path);
        result.push({ fieldKey, fileName: file.name, contentType: file.type, size: file.size, storagePath: path, uploadedAt: new Date().toISOString() });
        onProgress?.(uploaded.length, jobs.length);
      }
    } catch (err) {
      if (uploaded.length) await supabase.storage.from(CLAIM_ATTACHMENTS_BUCKET).remove(uploaded);
      throw err;
    }
    return result;
  },
};
