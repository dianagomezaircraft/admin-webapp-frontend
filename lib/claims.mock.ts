// lib/claims.mock.ts — demo data for the claims screens while the backend is not ready.
// ON only with NEXT_PUBLIC_CLAIMS_MOCK=true. All data is fictitious and lives in this browser (localStorage).
import type { Claim } from './claims';
import type { Airline } from './airlines';
import { BACKEND_TYPE_ALIASES, INITIAL_CLAIM_STATUS, type ClaimType } from './claims.config';
import { allowedTransitions, buildClaimNumber } from './claims.logic';

export const CLAIMS_MOCK = process.env.NEXT_PUBLIC_CLAIMS_MOCK === 'true';

const STORE_KEY = 'claims-demo-v1';
const DELAY_MS = 400; // so loading states (and the disabled button) are visible

const airline = (id: string, name: string, code: string): Airline => ({
  id, name, code, active: true, branding: { primaryColor: '#1d4ed8', secondaryColor: '#93c5fd' },
  createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z', _count: { users: 0, manualChapters: 0 },
});
export const MOCK_AIRLINES = [airline('demo-aa', 'American Airlines', 'AA'), airline('demo-zz', 'Demo Airlines', 'ZZ')];

function seed(n: number, type: ClaimType, status: string, day: number, location: string): Claim {
  const createdAt = `2026-12-${String(day).padStart(2, '0')}T15:00:00.000Z`;
  const event = (i: number, s: string) => ({ id: `demo-${n}-e${i}`, status: s, title: i === 1 ? 'Claim received' : 'Status changed', note: null, internal: false, createdAt: i === 1 ? createdAt : `2026-12-${String(day + 1).padStart(2, '0')}T15:00:00.000Z` });
  return {
    id: `demo-${n}`, number: buildClaimNumber('AA', type, n), type, status, lossDate: `2026-12-${String(day).padStart(2, '0')}T00:00:00.000Z`,
    registration: 'N723AV', location, reporterName: 'Carlos Mendoza', reporterEmail: 'carlos.mendoza@example.com',
    form: { fullName: 'Carlos Mendoza', email: 'carlos.mendoza@example.com', location, registration: 'N723AV', description: 'Demo data: event reported for testing purposes.' },
    attachments: [], events: status === INITIAL_CLAIM_STATUS ? [event(1, 'open')] : [event(1, 'open'), event(2, status)],
    airline: { id: 'demo-aa', name: 'American Airlines', code: 'AA' }, createdAt, updatedAt: createdAt,
  };
}

const seeds = (): Claim[] => [
  seed(1, 'incident', 'open', 14, 'MIA'),
  seed(2, 'incident', 'open', 12, 'BOG'),
  seed(3, 'injuries', 'inReview', 9, 'JFK'),
  seed(4, 'liability', 'awaitingYou', 7, 'DFW'),
  seed(5, 'major_loss', 'settled', 4, 'MIA'),
  seed(6, 'incident', 'closed', 2, 'LAX'),
];

let memory: Claim[] | null = null; // fallback when storage is not available
function load(): Claim[] {
  try {
    const saved = localStorage.getItem(STORE_KEY);
    if (saved) return JSON.parse(saved);
  } catch { /* use memory */ }
  return memory ?? seeds();
}
function save(claims: Claim[]) {
  memory = claims;
  try { localStorage.setItem(STORE_KEY, JSON.stringify(claims)); } catch { /* memory only */ }
}

const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/** Form keys the wizard sends -> keys the detail page reads (same as the backend `form`). */
const FORM_KEYS: Record<string, string> = {
  reporter_name: 'fullName', policy_number: 'policyNumber', aircraft_registration: 'registration', aircraft_type: 'aircraftType',
  flight_number: 'flightNumber', phase_of_operation: 'flightPhase', aircraft_status: 'aircraftStatus', damage_observed: 'damageOccurred',
  damage_description: 'damageDescription', injuries_involved: 'injuriesOccurred', injuries_description: 'injuriesText',
  estimated_loss_amount: 'estimatedAmount', third_party_involved: 'thirdPartyInvolved', third_party_name: 'thirdPartyName',
  third_party_type: 'thirdPartyType', third_party_contact: 'thirdPartyContact', third_party_insurer: 'theirInsurer',
  third_party_damage: 'claimDamage', amount_claimed: 'amountClaimed', claim_in_writing: 'writtenClaim', legal_action: 'legalAction',
  lawyer_name: 'lawyer', injured_person_name: 'injuredName', injured_person_role: 'injuredRole', number_injured: 'numberInjured',
  injury_severity: 'severity', medical_attention: 'medicalAttention', hospital_name: 'hospital', authorities_notified: 'authoritiesNotified',
  authority_report_ref: 'authorityRef', incident_category: 'category', loss_category: 'category',
};

/** Stands in for fetchWithAuth on /claims URLs, so lib/claims.ts handles the answers exactly as real ones. */
export async function mockClaimsFetch(url: string, options: RequestInit = {}): Promise<Response> {
  const { pathname, searchParams: q } = new URL(url);
  const method = options.method ?? 'GET';
  const [, key, action, attachmentId] = pathname.slice(pathname.indexOf('/claims')).split('/').filter(Boolean).map(decodeURIComponent); // ['claims', id, action, attachmentId]
  if (method !== 'GET') console.log(`[demo] ${method} ${pathname} ${options.body ?? ''}`);
  await new Promise((r) => setTimeout(r, DELAY_MS));
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new TypeError('Failed to fetch');

  const claims = load();
  const claim = claims.find((c) => c.id === key || c.number === key);

  if (!key && method === 'GET') {
    const text = q.get('q')?.toLowerCase();
    const found = claims.filter((c) =>
      (!q.get('status') || c.status === q.get('status')) &&
      (!q.get('type') || c.type === (BACKEND_TYPE_ALIASES[q.get('type')!] ?? q.get('type'))) &&
      (!q.get('airlineId') || c.airline?.id === q.get('airlineId')) &&
      (!q.get('dateFrom') || (c.lossDate ?? '').slice(0, 10) >= q.get('dateFrom')!) &&
      (!q.get('dateTo') || (!!c.lossDate && c.lossDate.slice(0, 10) <= q.get('dateTo')!)) &&
      (!text || [c.number, c.registration, c.reporterName, c.location].some((v) => v?.toLowerCase().includes(text))),
    ).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const page = Number(q.get('page')) || 1;
    const pageSize = Number(q.get('pageSize')) || 20;
    return reply(200, { success: true, data: found.slice((page - 1) * pageSize, page * pageSize), count: found.length, page, pageSize, totalPages: Math.ceil(found.length / pageSize) });
  }

  if (!key && method === 'POST') {
    const { type, data, attachments } = JSON.parse(String(options.body));
    const air = MOCK_AIRLINES.find((a) => a.id === data.company) ?? MOCK_AIRLINES[0];
    const now = new Date().toISOString();
    const seq = claims.filter((c) => c.type === type && c.airline?.id === air.id).length + 1;
    const form: Claim['form'] = Object.fromEntries(Object.entries(data).map(([k, v]) => [FORM_KEYS[k] ?? k, String(v)]));
    delete form.company;
    delete form.incident_datetime;
    const [date, time] = String(data.incident_datetime ?? '').split('T');
    if (time) form.time = time;
    const created: Claim = {
      id: `demo-${Date.now()}`, number: buildClaimNumber(air.code, type, seq), type, status: INITIAL_CLAIM_STATUS,
      lossDate: date ? `${date}T00:00:00.000Z` : null, registration: data.aircraft_registration ?? null, location: data.location ?? null,
      reporterName: data.reporter_name, reporterEmail: data.email, form,
      attachments: (attachments as { fileName: string; contentType: string; size: number }[]).map((a, i) => ({ id: `a${i}`, name: a.fileName, mimeType: a.contentType, sizeLabel: `${Math.ceil(a.size / 1024)} KB`, url: '', isPhoto: a.contentType.startsWith('image/') })),
      events: [{ id: 'e1', status: INITIAL_CLAIM_STATUS, title: 'Claim received', note: null, internal: false, createdAt: now }],
      airline: { id: air.id, name: air.name, code: air.code }, createdAt: now, updatedAt: now,
    };
    save([...claims, created]);
    return reply(201, { success: true, data: created });
  }

  if (!claim) return reply(404, { message: 'Not found' });
  if (action === 'status' && method === 'PATCH') {
    const body = JSON.parse(String(options.body));
    if (body.expectedStatus !== claim.status) return reply(409, { message: 'Conflict', currentStatus: claim.status });
    if (!allowedTransitions(claim.status).includes(body.status)) return reply(400, { message: 'This status change is not allowed' });
    claim.status = body.status;
    claim.updatedAt = new Date().toISOString();
    claim.events.push({ id: `${claim.id}-e${claim.events.length + 1}`, status: body.status, title: 'Status changed', note: body.note, internal: !!body.note, createdAt: claim.updatedAt });
    save(claims);
    return reply(200, { success: true, data: claim });
  }
  if (action === 'attachments' && attachmentId) return reply(404, { message: 'Demo data: files are not stored' });
  return reply(200, { success: true, data: claim });
}
