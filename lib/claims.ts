// lib/claims.ts — REST service. Contract (assumed): docs/claims-api-contract.md
import { fetchWithAuth } from './auth';
import { supabase } from './supabase';
import { BACKEND_TYPE_ALIASES, CLAIM_ATTACHMENTS_BUCKET, type ClaimType } from './claims.config';
import { safeStorageFileName, type ListClaimsParams, type ListClaimsResponse } from './claims.logic';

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

export interface ClaimEvent {
  id: string; status: string | null; title: string; note: string | null; internal: boolean; createdAt: string;
  // NOT in the backend Swagger yet (ClaimEvent has no author). Shown when the backend adds it; ask backend for this shape.
  actor?: { firstName?: string; lastName?: string; email?: string } | null;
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
  createdAt: string;
  updatedAt: string;
}

/** Swagger uses `error` on validation failures and `currentStatus` on a stale status update. */
export class ClaimStatusConflictError extends Error {
  currentStatus: string | null;
  constructor(currentStatus: string | null) {
    super('Someone else updated this claim.');
    this.name = 'ClaimStatusConflictError';
    this.currentStatus = currentStatus;
  }
}

async function fail(response: Response, fallback: string): Promise<never> {
  const error = await response.json().catch(() => ({}));
  const message = typeof error.message === 'string' ? error.message : typeof error.error === 'string' ? error.error : '';
  throw new Error(message || fallback);
}

function conflictStatus(body: { currentStatus?: unknown; data?: { currentStatus?: unknown; status?: unknown } } | null): string | null {
  const candidates = [body?.currentStatus, body?.data?.currentStatus, body?.data?.status];
  const found = candidates.find((v) => typeof v === 'string');
  return typeof found === 'string' ? found : null;
}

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
    // Backend sends 'majorLoss'; the rest of the module uses 'major_loss'.
    return { ...body, data: body.data.map((c) => ({ ...c, type: BACKEND_TYPE_ALIASES[c.type as string] ?? c.type })) };
  },

  /** GET /claims/:id (confirmed in the backend Swagger). 404 -> null. */
  async getById(id: string): Promise<Claim | null> {
    const response = await fetchWithAuth(`${API_URL}/claims/${encodeURIComponent(id)}`);
    if (response.status === 404) return null;
    if (!response.ok) await fail(response, 'Failed to fetch claim');
    const c = (await response.json()).data as Claim;
    return { ...c, type: BACKEND_TYPE_ALIASES[c.type as string] ?? c.type };
  },

  // PATCH /claims/:id/status { status, expectedStatus } — Swagger requires both (SUPER_ADMIN only).
  /** Returns the status the backend saved (from the response's claim), or null if the response has none. */
  async updateStatus(id: string, status: string, expectedStatus: string): Promise<string | null> {
    const response = await fetchWithAuth(`${API_URL}/claims/${encodeURIComponent(id)}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status, expectedStatus }),
    });
    if (response.status === 409) {
      const body = await response.json().catch(() => null);
      throw new ClaimStatusConflictError(conflictStatus(body));
    }
    if (!response.ok) await fail(response, 'Failed to update claim status');
    const body = await response.json().catch(() => null);
    return typeof body?.data?.status === 'string' ? body.data.status : null;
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
