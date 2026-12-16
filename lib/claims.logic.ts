// lib/claims.logic.ts — pure functions (no React, no network) driven by claims.config.ts
import {
  ATTACHMENT_LIMITS,
  CLAIMS_VIEW_ALL_ROLES,
  CLAIM_NUMBER,
  CLAIM_SCHEMAS,
  CLAIM_TYPE_ABBR,
  type ClaimType,
  type FieldDef,
} from './claims.config';

export type Values = Record<string, string>;
export type Errors = Record<string, string>;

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

/** UI-side mirror of the backend rule (the backend is the real enforcement). */
export const canAccessClaim = (user: ClaimUser, claim: { airlineId: string }) =>
  canViewAllClaims(user) || (!!user?.airlineId && user.airlineId === claim.airlineId);

/** Only ARTS (backend: SUPER_ADMIN) may change a claim's status. */
export const canChangeClaimStatus = canViewAllClaims;

/**
 * Internal events are for ARTS only. The backend must already strip them for airline users;
 * this is a second guard so the UI never renders one even if the API sent it.
 */
export const visibleEvents = <E extends { internal: boolean }>(events: E[], user: ClaimUser): E[] =>
  canViewAllClaims(user) ? events : events.filter((e) => !e.internal);

export const INTERNAL_NOTE_MAX = 2000;

/**
 * Builds the PATCH /claims/:id/status body. The note typed here is always internal: it is never
 * shown to the client. Without a note, the status change is a normal (client-visible) event.
 */
export function buildStatusUpdate(currentStatus: string, status: string, note: string):
  { ok: true; body: { status: string; note: string | null; internal: boolean } } | { ok: false; error: string } {
  if (!status) return { ok: false, error: 'Select a status' };
  if (status === currentStatus) return { ok: false, error: 'Select a status different from the current one' };
  const trimmed = note.trim();
  if (trimmed.length > INTERNAL_NOTE_MAX) return { ok: false, error: `Internal note must be ${INTERNAL_NOTE_MAX} characters or fewer` };
  return { ok: true, body: { status, note: trimmed || null, internal: !!trimmed } };
}
