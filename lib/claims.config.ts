// lib/claims.config.ts
// Single place for everything ARTS may still change. Form, validation and list
// columns are all generated from this file — edit data here, not components.
// Items marked "PENDING ARTS" are not confirmed product decisions.

export type ClaimType = 'incident' | 'major_loss' | 'injuries' | 'liability';

// PENDING ARTS: type abbreviations (YYYY in the claim number) are not defined yet.
// These are deliberately fake placeholders; length is not assumed to be 4.
export const CLAIM_TYPE_ABBR: Record<ClaimType, string> = {
  incident: 'TMP1',
  major_loss: 'TMP2',
  injuries: 'TMP3',
  liability: 'TMP4',
};

// The backend sends camelCase for this one type.
export const BACKEND_TYPE_ALIASES: Record<string, ClaimType> = { majorLoss: 'major_loss' };

export const CLAIM_TYPES: { id: ClaimType; label: string; description: string }[] = [
  { id: 'incident', label: 'Incident', description: 'An operational event such as a bird strike, ground collision or technical failure.' },
  { id: 'major_loss', label: 'Major Loss', description: 'Significant damage or loss of an aircraft, engine, cargo or equipment.' },
  { id: 'injuries', label: 'Injuries', description: 'Injury to crew, passengers, ground staff or third parties.' },
  { id: 'liability', label: 'Liability', description: 'A claim or demand made by a third party against the airline.' },
];

// Claim number: XX-YYYY-ZZZZ
// XX   = airline ATA code, used as stored in the airlines table.
//        PENDING ARTS: 2 or 3 characters — not validated here.
// YYYY = CLAIM_TYPE_ABBR[type]
// ZZZZ = zero-padded sequence. ASSUMPTION (confirm with ARTS): counter is per airline + type.
export const CLAIM_NUMBER = {
  seqDigits: 4,
  separator: '-',
} as const;

// PENDING ARTS: status catalog. Ids are the ones the existing backend returns (seen in real data);
// unknown ids fall back to a humanized label. ARTS changes status from the claim detail page (select + confirm modal, optional internal note).
export const CLAIM_STATUSES = [
  { id: 'open', label: 'Open', variant: 'blue' },
  { id: 'inReview', label: 'In review', variant: 'yellow' },
  { id: 'awaitingYou', label: 'Awaiting you', variant: 'red' },
  { id: 'settled', label: 'Settled', variant: 'green' },
  { id: 'closed', label: 'Closed', variant: 'gray' },
] as const;
export const INITIAL_CLAIM_STATUS = 'open';

// Transitions the backend accepts (PATCH /claims/:id/status). Anything else is refused server-side.
export const CLAIM_TRANSITIONS: Record<string, readonly string[]> = {
  open: ['inReview'],
  inReview: ['awaitingYou', 'settled', 'closed'],
  awaitingYou: ['inReview', 'settled', 'closed'],
  settled: ['closed'],
  closed: [],
};

// Attachment limits. Photo limits come from the approved mockup (the field sheet says "any amount").
// PENDING ARTS: other_files limits are temporary (same as photos).
const MB = 1024 * 1024;
export const ATTACHMENT_LIMITS = {
  photos: { maxCount: 10, maxBytes: 10 * MB, accept: ['image/jpeg', 'image/png'] as string[] | null },
  other_files: { maxCount: 10, maxBytes: 10 * MB, accept: null as string[] | null },
} as const;
export const CLAIM_ATTACHMENTS_BUCKET = 'claim-attachments';

// PENDING ARTS: today only SUPER_ADMIN sees every airline's claims.
// A future "ARTS admin" role is a one-line addition here.
export const CLAIMS_VIEW_ALL_ROLES: string[] = ['SUPER_ADMIN'];

export const DESCRIPTION_LIMITS = { min: 20, max: 2000 } as const;

// ---------------------------------------------------------------- field schema

export type FieldType = 'text' | 'textarea' | 'datetime' | 'number' | 'select' | 'airline' | 'location' | 'file';

export interface FieldDef {
  key: string;
  label: string;
  type: FieldType;
  /** Wizard step: 1 Reporter, 2 What & where, 3 Details, 4 Description & files */
  step: 1 | 2 | 3 | 4;
  required: boolean;
  options?: readonly string[];
  /** Shown (and required if `required`) only when values[key] === equals */
  showIf?: { key: string; equals: string };
  format?: 'email' | 'phone';
  min?: number;
  integer?: boolean;
  decimals?: number;
  minLength?: number;
  maxLength?: number;
  hint?: string;
  /** Non-blocking warning shown when the field equals `whenEquals` */
  notice?: { whenEquals: string; text: string };
}

export const WIZARD_STEPS = [
  { step: 1, label: 'Reporter' },
  { step: 2, label: 'What and where' },
  { step: 3, label: 'Details' },
  { step: 4, label: 'Description and files' },
] as const;

const YES_NO = ['Yes', 'No'] as const;
const PHASES = ['Parked', 'Ground handling', 'Taxi', 'Takeoff', 'Climb', 'Cruise', 'Descent', 'Approach', 'Landing', 'Maintenance', 'Other'] as const;

type Extra = Partial<Omit<FieldDef, 'key' | 'label' | 'type' | 'step' | 'required'>>;
const f = (key: string, label: string, type: FieldType, step: FieldDef['step'], required: boolean, extra: Extra = {}): FieldDef =>
  ({ key, label, type, step, required, ...extra });

const COMMON: FieldDef[] = [
  f('reporter_name', 'Reporter full name', 'text', 1, true),
  f('company', 'Airline / Operator', 'airline', 1, true),
  f('email', 'Email', 'text', 1, true, { format: 'email' }),
  f('phone', 'Phone', 'text', 1, true, { format: 'phone', hint: 'Country code + number, e.g. +1 555 123 4567' }),
  f('policy_number', 'Policy number', 'text', 1, false, { hint: 'Optional — can be added later' }),
  f('incident_datetime', 'Date and time of incident', 'datetime', 2, true),
  f('location', 'Location of incident', 'location', 2, true, { hint: 'Airport (IATA/ICAO code) or free text' }),
];

const aircraft = (regRequired: boolean, othersRequired: boolean): FieldDef[] => [
  f('aircraft_registration', 'Aircraft registration', 'text', 2, regRequired),
  f('aircraft_type', 'Aircraft type / model', 'text', 2, othersRequired),
  f('flight_number', 'Flight number', 'text', 2, othersRequired),
  f('phase_of_operation', 'Phase of operation', 'select', 2, othersRequired, { options: PHASES }),
];

const authorities = (required: boolean): FieldDef[] => [
  f('authorities_notified', 'Authorities notified', 'select', 3, required, { options: YES_NO }),
  f('authority_report_ref', 'Authority report reference', 'text', 3, true, { showIf: { key: 'authorities_notified', equals: 'Yes' } }),
];

const closing: FieldDef[] = [
  f('description', 'Description of what happened', 'textarea', 4, true, { minLength: DESCRIPTION_LIMITS.min, maxLength: DESCRIPTION_LIMITS.max }),
  f('photos', 'Photos', 'file', 4, false),
  f('other_files', 'Other files', 'file', 4, false),
];

export const CLAIM_SCHEMAS: Record<ClaimType, FieldDef[]> = {
  incident: [
    ...COMMON,
    f('incident_category', 'Incident category', 'select', 2, true, { options: ['Bird strike', 'Ground collision', 'Foreign object damage', 'Weather', 'Technical failure', 'Other'] }),
    ...aircraft(true, false),
    f('damage_observed', 'Damage observed', 'select', 3, true, { options: YES_NO }),
    f('damage_description', 'Damage description', 'textarea', 3, true, { showIf: { key: 'damage_observed', equals: 'Yes' } }),
    f('injuries_involved', 'Injuries involved', 'select', 3, true, {
      options: YES_NO,
      notice: { whenEquals: 'Yes', text: 'We recommend also opening an Injuries claim.' },
    }),
    f('injuries_description', 'Injuries description (how many injured / how many fatal)', 'textarea', 3, true, { showIf: { key: 'injuries_involved', equals: 'Yes' } }),
    ...authorities(false),
    ...closing,
  ],
  major_loss: [
    ...COMMON,
    f('loss_category', 'Loss category', 'select', 2, true, { options: ['Aircraft (hull)', 'Engine', 'Cargo', 'Equipment', 'Total loss', 'Other'] }),
    ...aircraft(true, true),
    f('aircraft_status', 'Aircraft operational status', 'select', 3, true, { options: ['In service', 'Grounded', 'Out of service'] }),
    f('damage_description', 'Damage description', 'textarea', 3, true),
    f('estimated_loss_amount', 'Estimated loss amount (USD)', 'number', 3, false, { min: 0, decimals: 2 }),
    f('third_party_involved', 'Third party involved', 'select', 3, true, { options: YES_NO }),
    f('third_party_name', 'Third party name', 'text', 3, true, { showIf: { key: 'third_party_involved', equals: 'Yes' } }),
    ...authorities(true),
    ...closing,
  ],
  injuries: [
    ...COMMON,
    f('injured_person_name', 'Injured person name', 'text', 2, false),
    f('injured_person_role', 'Injured person role', 'select', 2, true, { options: ['Crew', 'Passenger', 'Ground staff', 'Third party'] }),
    f('number_injured', 'Number of injured people', 'number', 2, true, { min: 1, integer: true }),
    f('injury_severity', 'Injury severity', 'select', 2, true, { options: ['Minor', 'Serious', 'Fatal'] }),
    f('injury_description', 'Injury description', 'textarea', 2, true),
    f('medical_attention', 'Medical attention', 'select', 3, true, { options: ['None', 'First aid', 'Hospital'] }),
    f('hospital_name', 'Hospital / clinic name', 'text', 3, true, { showIf: { key: 'medical_attention', equals: 'Hospital' } }),
    ...aircraft(false, false).map((x) => ({ ...x, step: 3 as const })),
    f('witnesses', 'Witnesses (names and contact)', 'textarea', 3, false),
    ...authorities(false),
    ...closing,
  ],
  liability: [
    ...COMMON,
    f('third_party_name', 'Third party name', 'text', 2, true),
    f('third_party_type', 'Third party type', 'select', 2, true, { options: ['Person', 'Company', 'Government entity'] }),
    f('third_party_contact', 'Third party contact', 'text', 2, false),
    f('third_party_insurer', 'Third party insurer', 'text', 2, false),
    f('third_party_damage', 'Damage / loss suffered by the third party', 'textarea', 2, true),
    // Required in the UI per ARTS meeting of 7-Dec, although the original field sheet lists it as optional.
    f('amount_claimed', 'Amount claimed by the third party (USD)', 'number', 3, true, { min: 0, decimals: 2 }),
    f('claim_in_writing', 'Claim received in writing', 'select', 3, true, { options: YES_NO }),
    f('legal_action', 'Legal action started', 'select', 3, true, { options: YES_NO }),
    f('lawyer_name', 'Lawyer / law firm', 'text', 3, false, { showIf: { key: 'legal_action', equals: 'Yes' } }),
    ...aircraft(false, false).map((x) => ({ ...x, step: 3 as const })),
    ...authorities(false),
    ...closing,
  ],
};

// List table columns (generated from here). `key` is a path into the claim returned by the backend.
export const CLAIM_LIST_COLUMNS = [
  { key: 'number', label: 'Claim number', kind: 'text' },
  { key: 'type', label: 'Type', kind: 'type' },
  { key: 'airline', label: 'Airline', kind: 'airline' },
  { key: 'lossDate', label: 'Date of incident', kind: 'lossDate' },
  { key: 'reporterName', label: 'Reporter', kind: 'text' },
  { key: 'status', label: 'Status', kind: 'status' },
  { key: 'createdAt', label: 'Created', kind: 'date' },
] as const;

// Read-only detail view: backend `form` keys -> labels (null/empty values are skipped).
export const CLAIM_DETAIL_FIELDS: { key: string; label: string }[] = [
  { key: 'fullName', label: 'Reporter full name' },
  { key: 'email', label: 'Email' },
  { key: 'phone', label: 'Phone' },
  { key: 'policyNumber', label: 'Policy number' },
  { key: 'location', label: 'Location of incident' },
  { key: 'category', label: 'Category' },
  { key: 'registration', label: 'Aircraft registration' },
  { key: 'aircraftType', label: 'Aircraft type / model' },
  { key: 'flightNumber', label: 'Flight number' },
  { key: 'flightPhase', label: 'Phase of operation' },
  { key: 'aircraftStatus', label: 'Aircraft operational status' },
  { key: 'description', label: 'Description of what happened' },
  { key: 'damageOccurred', label: 'Damage observed' },
  { key: 'damageDescription', label: 'Damage description' },
  { key: 'injuriesOccurred', label: 'Injuries involved' },
  { key: 'injuriesText', label: 'Injuries description' },
  { key: 'estimatedAmount', label: 'Estimated amount (USD)' },
  { key: 'thirdPartyInvolved', label: 'Third party involved' },
  { key: 'thirdPartyName', label: 'Third party name' },
  { key: 'thirdPartyType', label: 'Third party type' },
  { key: 'thirdPartyContact', label: 'Third party contact' },
  { key: 'theirInsurer', label: 'Third party insurer' },
  { key: 'claimDamage', label: 'Damage / loss suffered by the third party' },
  { key: 'amountClaimed', label: 'Amount claimed (USD)' },
  { key: 'writtenClaim', label: 'Claim received in writing' },
  { key: 'legalAction', label: 'Legal action started' },
  { key: 'lawyer', label: 'Lawyer / law firm' },
  { key: 'injuredName', label: 'Injured person name' },
  { key: 'injuredRole', label: 'Injured person role' },
  { key: 'numberInjured', label: 'Number of injured people' },
  { key: 'severity', label: 'Injury severity' },
  { key: 'medicalAttention', label: 'Medical attention' },
  { key: 'hospital', label: 'Hospital / clinic name' },
  { key: 'witnesses', label: 'Witnesses' },
  { key: 'authoritiesNotified', label: 'Authorities notified' },
  { key: 'authorityRef', label: 'Authority report reference' },
];

// Visual-only for now: the wizard does NOT send anything (no API call, no Storage upload).
// PENDING ARTS: set to true only once the create endpoint and attachment storage are agreed.
export const CLAIMS_SUBMIT_ENABLED = false;

// PENDING ARTS: provisional maximum length of a claim message.
export const MESSAGE_MAX_LENGTH = 2000;

// PENDING ARTS: provisional maximum of delivery attempts per message (the server enforces the real one).
export const MESSAGE_MAX_ATTEMPTS = 3;
// How often the message list is re-read while a message is still waiting for its delivery result.
export const MESSAGE_POLL_MS = 10_000;
