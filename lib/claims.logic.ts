// lib/claims.logic.ts — pure functions (no React, no network) driven by claims.config.ts
import {
  ATTACHMENT_LIMITS,
  BACKEND_TYPE_ALIASES,
  CLAIMS_VIEW_ALL_ROLES,
  CLAIM_STATUSES,
  CLAIM_TRANSITIONS,
  CLAIM_NUMBER,
  CLAIM_SCHEMAS,
  CLAIM_TYPE_ABBR,
  CLAIM_TYPES,
  type ClaimType,
  type FieldDef,
} from './claims.config';

export type Values = Record<string, string>;
export type Errors = Record<string, string>;

/** True when the user changed a field relative to the prefilled baseline (trimmed). */
export function formValuesDiffer(values: Values, baseline: Values): boolean {
  const keys = new Set([...Object.keys(values), ...Object.keys(baseline)]);
  for (const key of keys) {
    if ((values[key] ?? '').trim() !== (baseline[key] ?? '').trim()) return true;
  }
  return false;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^\+\d[\d\s-]{6,17}$/;

export const isVisible = (field: FieldDef, values: Values) =>
  !field.showIf || values[field.showIf.key] === field.showIf.equals;

export const visibleFields = (type: ClaimType, values: Values, step?: number) =>
  CLAIM_SCHEMAS[type].filter((f) => (step === undefined || f.step === step) && isVisible(f, values));

export function validateField(field: FieldDef, values: Values, now = new Date()): string | null {
  if (field.type === 'file') return null;
  const raw = (values[field.key] ?? '').trim();

  if (!raw) return field.required ? `${field.label} is required` : null;

  if (field.format === 'email' && !EMAIL_RE.test(raw)) return 'Enter a valid email address';
  if (field.format === 'phone' && !PHONE_RE.test(raw)) return 'Enter a phone number with country code, e.g. +1 555 123 4567';

  if (field.type === 'datetime') {
    const d = new Date(raw);
    if (Number.isNaN(d.getTime())) return `${field.label} is not a valid date`;
    if (d.getTime() > now.getTime()) return `${field.label} cannot be in the future`;
  }

  if (field.minLength && raw.length < field.minLength) return `${field.label} must be at least ${field.minLength} characters`;
  const max = field.maxLength ?? (field.type === 'textarea' ? 2000 : 255);
  if (raw.length > max) return `${field.label} must be ${max} characters or fewer`;

  if (field.type === 'number') {
    if (!/^-?\d+(\.\d+)?$/.test(raw)) return `${field.label} must be a valid number`;
    if (field.integer && !/^-?\d+$/.test(raw)) return `${field.label} must be a whole number`;
    if (field.min !== undefined && Number(raw) < field.min) return `${field.label} must be ${field.min} or more`;
    if (field.decimals !== undefined && (raw.split('.')[1]?.length ?? 0) > field.decimals) {
      return `${field.label} can have at most ${field.decimals} decimal places`;
    }
  }

  if (field.options && !field.options.includes(raw)) return `Select a valid option for ${field.label}`;
  return null;
}

export function validateFields(fields: FieldDef[], values: Values, now = new Date()): Errors {
  const errors: Errors = {};
  for (const f of fields) {
    if (!isVisible(f, values)) continue; // hidden fields are never required
    const e = validateField(f, values, now);
    if (e) errors[f.key] = e;
  }
  return errors;
}

export const validateStep = (type: ClaimType, step: number, values: Values, now = new Date()) =>
  validateFields(CLAIM_SCHEMAS[type].filter((f) => f.step === step), values, now);

export const validateAll = (type: ClaimType, values: Values, now = new Date()) =>
  validateFields(CLAIM_SCHEMAS[type], values, now);

/** Only visible, non-file, non-empty fields are saved. Numbers are stored as numbers. */
export function buildClaimData(type: ClaimType, values: Values): Record<string, string | number> {
  const data: Record<string, string | number> = {};
  for (const f of visibleFields(type, values)) {
    if (f.type === 'file') continue;
    const v = (values[f.key] ?? '').trim();
    if (v) data[f.key] = f.type === 'number' ? Number(v) : v;
  }
  return data;
}

// ---------------------------------------------------------------- attachments

/**
 * Basename safe to embed in a Storage path. Drops directories and `..` so a name like
 * `../../secret` cannot escape `<requestId>/<fieldKey>/`.
 */
export function safeStorageFileName(name: string): string {
  const base = name.split(/[/\\]/).pop() ?? '';
  const cleaned = base.replace(/[^\w.-]/g, '_').replace(/\.{2,}/g, '.').replace(/^\.+/, '');
  return cleaned || 'file';
}

/** Returns an error message, or null if the file may be added to `key` given `currentCount` already attached. */
export function validateFile(file: { name: string; type: string; size: number }, key: 'photos' | 'other_files', currentCount: number): string | null {
  const lim = ATTACHMENT_LIMITS[key];
  if (currentCount >= lim.maxCount) return `You can attach at most ${lim.maxCount} files here`;
  if (lim.accept && !lim.accept.includes(file.type)) return `${file.name}: only JPG or PNG images are allowed`;
  if (file.size > lim.maxBytes) return `${file.name}: file is larger than ${Math.round(lim.maxBytes / 1024 / 1024)} MB`;
  return null;
}

// ---------------------------------------------------------------- claim number

export const buildClaimNumber = (ataCode: string, type: ClaimType, seq: number) =>
  [ataCode, CLAIM_TYPE_ABBR[type], String(seq).padStart(CLAIM_NUMBER.seqDigits, '0')].join(CLAIM_NUMBER.separator);

/** Valid when: non-empty code, abbreviation from config, numeric sequence of the configured width. */
export function isValidClaimNumber(n: string): boolean {
  const parts = n.split(CLAIM_NUMBER.separator);
  if (parts.length !== 3) return false;
  const [code, abbr, seq] = parts;
  return !!code && Object.values(CLAIM_TYPE_ABBR).includes(abbr) && new RegExp(`^\\d{${CLAIM_NUMBER.seqDigits}}$`).test(seq);
}

// ---------------------------------------------------------------- permissions

type ClaimUser = { role?: string; airlineId?: string | null } | null | undefined;

export const canViewAllClaims = (user: ClaimUser) => !!user?.role && CLAIMS_VIEW_ALL_ROLES.includes(user.role);

/** UI-side mirror of the backend rule (the backend is the real enforcement). Accepts `airlineId` or `airline.id`. */
export const canAccessClaim = (
  user: ClaimUser,
  claim: { airlineId?: string | null; airline?: { id: string } | null },
) => {
  if (canViewAllClaims(user)) return true;
  const airlineId = claim.airlineId ?? claim.airline?.id;
  return !!user?.airlineId && !!airlineId && user.airlineId === airlineId;
};

/** Next statuses the Swagger allows from `from`. Empty when the claim cannot move. */
export const allowedStatusTransitions = (from: string): string[] => [...(CLAIM_TRANSITIONS[from] ?? [])];

/** Only ARTS (backend: SUPER_ADMIN) may change a claim's status. */
export const canChangeClaimStatus = canViewAllClaims;

/**
 * Internal events are for ARTS only. The backend must already strip them for airline users;
 * this is a second guard so the UI never renders one even if the API sent it.
 */
export const visibleEvents = <E extends { internal: boolean }>(events: E[], user: ClaimUser): E[] =>
  canViewAllClaims(user) ? events : events.filter((e) => !e.internal);

/** Agreed with backend: `ClaimStatusUpdate.note` maxLength. */
export const INTERNAL_NOTE_MAX = 2000;

/** PATCH /claims/:id/status body. `expectedStatus` = the status last read (backend answers 409 if it changed). */
export interface StatusUpdateBody { status: string; expectedStatus: string; note: string | null }

export const allowedTransitions = (status: string): readonly string[] => allowedStatusTransitions(status);

/**
 * Builds the PATCH /claims/:id/status body. `expectedStatus` is the status we last read: the backend
 * answers 409 if someone else changed it. The note is always internal (never shown to the client).
 */
export function buildStatusUpdate(currentStatus: string, status: string, note: string):
  { ok: true; body: StatusUpdateBody } | { ok: false; error: string } {
  if (!status) return { ok: false, error: 'Select a status' };
  if (status === currentStatus) return { ok: false, error: 'Select a status different from the current one' };
  if (!allowedTransitions(currentStatus).includes(status)) return { ok: false, error: 'This status change is not allowed' };
  const trimmed = note.trim();
  if (trimmed.length > INTERNAL_NOTE_MAX) return { ok: false, error: `Internal note must be ${INTERNAL_NOTE_MAX} characters or fewer` };
  return { ok: true, body: { status, expectedStatus: currentStatus, note: trimmed || null } };
}

// ---------------------------------------------------------------- history

/** Newest first. `from` = status of the previous event that had one (null for the first / non-status events). */
export function buildHistory<E extends { status: string | null; createdAt: string }>(events: E[]): (E & { from: string | null })[] {
  let prev: string | null = null;
  return [...events]
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
    .map((e) => {
      const from = e.status && prev && prev !== e.status ? prev : null;
      if (e.status) prev = e.status;
      return { ...e, from };
    })
    .reverse();
}

export type StatusVariant = (typeof CLAIM_STATUSES)[number]['variant'] | 'gray';

/** Label + badge variant for a status id. Unknown ids get a humanized label and gray. */
export const statusLabel = (id: string): { label: string; variant: StatusVariant } =>
  CLAIM_STATUSES.find((s) => s.id === id) ?? { label: id.replace(/([A-Z])/g, ' $1').replace(/^./, (x) => x.toUpperCase()), variant: 'gray' };

const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;

/** Groups (already ordered) events by calendar day in the user's local time zone. Labels: Today / Yesterday / "Dec 15, 2026". */
export function groupByDay<E extends { createdAt: string }>(events: E[], now = new Date()): { key: string; label: string; items: E[] }[] {
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const groups: { key: string; label: string; items: E[] }[] = [];
  for (const e of events) {
    const d = new Date(e.createdAt);
    const key = dayKey(d);
    let g = groups.find((x) => x.key === key);
    if (!g) {
      const label = key === dayKey(now) ? 'Today' : key === dayKey(yesterday) ? 'Yesterday'
        : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
      g = { key, label, items: [] };
      groups.push(g);
    }
    g.items.push(e);
  }
  return groups;
}

// ---------------------------------------------------------------- list filters (URL <-> API)

export const CLAIMS_PAGE_SIZE = 20;

/** Search text -> canonical form sent to the backend: trimmed, upper case ("  arts-000001 " -> "ARTS-000001"). */
export const normalizeClaimId = (s: string): string => s.trim().toUpperCase();

/** Trailing-edge debounce: only the last call within `ms` runs. */
export function debounce<A extends unknown[]>(fn: (...a: A) => void, ms: number) {
  let t: ReturnType<typeof setTimeout> | undefined;
  const d = (...a: A) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
  d.cancel = () => clearTimeout(t);
  return d;
}

/** Filters as they live in the URL (`type` uses the frontend id, `airline` is the airline code). */
export interface ClaimFilters {
  page: number;
  airline?: string;
  type?: ClaimType;
  status?: string;
  q?: string;
  /** Agent id, or UNASSIGNED. ARTS only. */
  agent?: string;
  /** Incident-date range, YYYY-MM-DD, inclusive. Sent to the API as dateFrom/dateTo. */
  from?: string;
  to?: string;
}

/** Date range counts. `airlineApplied` is true only when the airline code resolved to an id. */
export function hasClaimFilters(f: ClaimFilters, airlineApplied = false): boolean {
  return !!(f.q || f.type || f.status || f.agent || f.from || f.to || airlineApplied);
}

/** Query params of GET /claims (backend Swagger). `type` uses the backend id (`majorLoss`). */
export interface ListClaimsParams {
  page: number;
  pageSize: number;
  status?: string;
  type?: string;
  q?: string;
  airlineId?: string;
  dateFrom?: string;
  dateTo?: string;
  /** PROPOSED, not in the Swagger yet: agent id, or UNASSIGNED. */
  assignedTo?: string;
}

/** Value of the agent filter for claims without an agent, in the URL and in the API. */
export const UNASSIGNED = 'unassigned';

/** The backend answered with claims outside the agent filter: it does not support the filter (yet). */
export class AgentFilterError extends Error {
  constructor() {
    super('Filtering by agent is not available yet.');
    this.name = 'AgentFilterError';
  }
}

/** False when a claim does not belong to the agent filter. A claim that does not say its agent never matches. */
export const matchesAgent = (claim: { assignedTo?: { id: string } | null }, assignedTo: string): boolean =>
  assignedTo === UNASSIGNED ? claim.assignedTo === null : claim.assignedTo?.id === assignedTo;

/** Agents as filter options, by name. Inactive ones stay (they may have claims); repeated names also show the email. */
export function agentOptions(agents: { id: string; name: string; email?: string; active?: boolean }[]): { id: string; label: string }[] {
  const names = agents.map((a) => a.name || a.email || a.id);
  return agents
    .map((a, i) => {
      const repeated = names.filter((n) => n === names[i]).length > 1 && a.email && a.email !== names[i];
      return { id: a.id, label: `${names[i]}${repeated ? ` (${a.email})` : ''}${a.active === false ? ' (inactive)' : ''}` };
    })
    .sort((a, b) => a.label.localeCompare(b.label));
}

/** Filters the counters follow. Not `status`: the counters are the breakdown by status. */
export type ClaimCountParams = Omit<ListClaimsParams, 'page' | 'pageSize' | 'status'>;

/** List params -> counter params. */
export function toCountParams(params: ListClaimsParams): ClaimCountParams {
  const { type, q, airlineId, dateFrom, dateTo, assignedTo } = params;
  return { type, q, airlineId, dateFrom, dateTo, assignedTo };
}

/** Claims per status, known statuses included even with 0. Each item counts as 1, or as `count` if it is already a total. */
export function countByStatus(items: { status: string; count?: number }[]): Record<string, number> {
  const counts: Record<string, number> = Object.fromEntries(CLAIM_STATUSES.map((s) => [s.id, 0]));
  for (const { status, count = 1 } of items) counts[status] = (counts[status] ?? 0) + count;
  return counts;
}

export interface ListClaimsResponse<T> {
  data: T[];
  count: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

const isIsoDate = (s: string) => {
  const d = new Date(`${s}T00:00:00Z`);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};

/** Reads filters from a URL. Invalid values are ignored; an empty URL gives `{ page: 1 }`. */
export function parseClaimFilters(sp: { get(name: string): string | null }): ClaimFilters {
  const filters: ClaimFilters = { page: 1 };
  const page = sp.get('page')?.trim() ?? '';
  if (/^\d+$/.test(page) && Number(page) >= 1 && Number.isSafeInteger(Number(page))) filters.page = Number(page);

  const airline = sp.get('airline')?.trim() ?? '';
  if (/^[A-Za-z0-9]{1,10}$/.test(airline)) filters.airline = airline;

  const type = sp.get('type')?.trim() ?? '';
  if (CLAIM_TYPES.some((t) => t.id === type)) filters.type = type as ClaimType;

  const status = sp.get('status')?.trim() ?? '';
  if (CLAIM_STATUSES.some((s) => s.id === status)) filters.status = status;

  const agent = sp.get('agent')?.trim() ?? '';
  if (/^[\w-]{1,64}$/.test(agent)) filters.agent = agent;

  const q = normalizeClaimId(sp.get('q') ?? '');
  if (q) filters.q = q.slice(0, 100);

  const from = sp.get('from')?.trim() ?? '';
  if (isIsoDate(from)) filters.from = from;
  const to = sp.get('to')?.trim() ?? '';
  if (isIsoDate(to)) filters.to = to;
  return filters;
}

/** Inverse of parseClaimFilters. Empty values and `page=1` are left out. */
export function serializeClaimFilters(f: ClaimFilters): URLSearchParams {
  const sp = new URLSearchParams();
  if (f.airline) sp.set('airline', f.airline);
  if (f.type) sp.set('type', f.type);
  if (f.status) sp.set('status', f.status);
  if (f.agent) sp.set('agent', f.agent);
  if (f.q) sp.set('q', f.q);
  if (f.from) sp.set('from', f.from);
  if (f.to) sp.set('to', f.to);
  if (f.page > 1) sp.set('page', String(f.page));
  return sp;
}

/** URL filters -> GET /claims params. Airline code -> airlineId (unknown code: omitted); major_loss -> majorLoss; from/to -> dateFrom/dateTo. */
export function toApiParams(f: ClaimFilters, airlines: { id: string; code: string }[] = []): ListClaimsParams {
  const params: ListClaimsParams = { page: f.page, pageSize: CLAIMS_PAGE_SIZE };
  if (f.status) params.status = f.status;
  if (f.type) params.type = Object.entries(BACKEND_TYPE_ALIASES).find(([, v]) => v === f.type)?.[0] ?? f.type;
  if (f.q) params.q = f.q;
  if (f.from) params.dateFrom = f.from;
  if (f.to) params.dateTo = f.to;
  if (f.agent) params.assignedTo = f.agent;
  const airlineId = f.airline ? airlines.find((a) => a.code.toLowerCase() === f.airline!.toLowerCase())?.id : undefined;
  if (airlineId) params.airlineId = airlineId;
  return params;
}

// ---- Detail page: every field the client sent ----

/** `thirdPartyFoo` / `other_files` -> "Third party foo" / "Other files" (label for fields without one in config). */
export function humanizeKey(key: string): string {
  const words = key.replace(/_/g, ' ').replace(/([a-z0-9])([A-Z])/g, '$1 $2').trim().toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Only displayable values: non-empty strings, booleans and finite numbers (as text). Arrays/objects are dropped. */
function displayValue(v: unknown): string | boolean | null {
  if (typeof v === 'string') return v === '' ? null : v;
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  return null;
}

/**
 * Known fields first (config order), then any other key the client sent; empty values and `skip` keys are dropped.
 * The backend shape is not guaranteed, so non-primitive values (e.g. attachment metadata) are skipped, never rendered.
 */
export function claimFormRows(
  form: Record<string, unknown> | null | undefined,
  known: { key: string; label: string }[],
  skip: string[] = [],
): { label: string; value: string | boolean }[] {
  if (!form) return [];
  const knownKeys = new Set(known.map((f) => f.key));
  const extras = Object.keys(form).filter((k) => !knownKeys.has(k) && !skip.includes(k)).map((key) => ({ key, label: humanizeKey(key) }));
  return [...known.filter((f) => !skip.includes(f.key)), ...extras]
    .map((f) => ({ label: f.label, value: displayValue(form[f.key]) }))
    .filter((r): r is { label: string; value: string | boolean } => r.value !== null);
}
