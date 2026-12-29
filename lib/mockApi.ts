// Dummy backend for QA/demo while the real API is unavailable. Enabled only with NEXT_PUBLIC_USE_MOCK_API=true
// (see isMockApi in lib/auth.ts); never used otherwise. Shapes follow the backend Swagger (`/api-docs`).
// State lives in memory: a page reload resets status changes.
import type { Agent, Claim, ClaimEvent } from './claims';
import { INTERNAL_NOTE_MAX, allowedTransitions, matchesAgent } from './claims.logic';

type MockClaim = Claim;

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const day = (d: number, h = 9) => new Date(Date.UTC(2026, 11, d, h, 0)).toISOString();
// Same shape as the real backend (seen in QA): an internal note comes in `internalNote.body`, not in `note`.
const ev = (id: string, status: string | null, createdAt: string, note: string | null = null): ClaimEvent =>
  ({ id, status, title: status ? '' : 'Note', note: null, internal: Boolean(note), createdAt, ...(note ? { internalNote: { body: note } } : {}) }) as ClaimEvent;

const AIRLINE = { id: uuid(900), name: 'Avianca Demo', code: 'AV' };

// PROPOSED: the real API does not filter by agent yet, and sends `assignedTo` as null.
const ANA: Agent = { id: uuid(801), name: 'Ana Agent', email: 'ana.agent@example.com', active: true };
const LUIS: Agent = { id: uuid(802), name: 'Luis Agent', email: 'luis.agent@example.com', active: false };
const SARA: Agent = { id: uuid(803), name: 'Sara Agent', email: 'sara.agent@example.com', active: true };

const SEED: MockClaim[] = [
  {
    id: uuid(1), number: 'ARTS-000001', type: 'incident', status: 'inReview',
    lossDate: day(1), registration: 'N123AV', location: 'Bogota El Dorado (BOG)',
    reporterName: 'Laura Martinez', reporterEmail: 'laura.martinez@airline.test',
    form: {
      fullName: 'Laura Martinez', email: 'laura.martinez@airline.test', phone: '+57 300 000 0000', time: '14:35',
      policyNumber: 'POL-2026-0042', location: 'Bogota El Dorado (BOG)', category: 'Bird strike',
      registration: 'N123AV', aircraftType: 'A320neo', flightNumber: 'AV9301', flightPhase: 'Approach',
      aircraftStatus: 'Grounded', description: 'Bird strike on final approach to runway 13L. Left engine inlet and radome damaged.',
      damageOccurred: true, damageDescription: 'Dented radome and inlet lip, fan blades under inspection.',
      injuriesOccurred: false, estimatedAmount: '185000', authoritiesNotified: true, authorityRef: 'AEROCIVIL-INC-7781',
      // Field not in the portal's label config: must still be shown (humanized label).
      runwayCondition: 'Wet',
    },
    attachments: [
      { id: uuid(101), name: 'incident-report.pdf', sizeLabel: '1 KB', mimeType: 'application/pdf', url: '', isPhoto: false },
      { id: uuid(102), name: 'damage-photo.svg', sizeLabel: '1 KB', mimeType: 'image/svg+xml', url: '', isPhoto: true },
      { id: uuid(103), name: 'witness-statement.txt', sizeLabel: '1 KB', mimeType: 'text/plain', url: '', isPhoto: false },
    ],
    events: [ev('e1', 'open', day(1, 15)), ev('e2', 'inReview', day(2, 10)), ev('e3', null, day(2, 11), 'Engine borescope requested.')],
    airline: AIRLINE, assignedTo: ANA, createdAt: day(1, 15), updatedAt: day(2, 11),
  },
  {
    id: uuid(2), number: 'ARTS-000002', type: 'liability', status: 'open',
    lossDate: day(5), registration: 'N456AV', location: 'Medellin (MDE)',
    reporterName: 'Carlos Rios', reporterEmail: 'carlos.rios@airline.test',
    form: {
      fullName: 'Carlos Rios', email: 'carlos.rios@airline.test', phone: '+57 301 000 0000', time: '08:10',
      location: 'Medellin (MDE)', description: 'Ground handling vehicle claims the aircraft wingtip scraped it during pushback.',
      thirdPartyInvolved: true, thirdPartyName: 'Ground Services SAS', thirdPartyType: 'Company', amountClaimed: '12000',
      writtenClaim: true, legalAction: false,
    },
    attachments: [],
    events: [ev('e4', 'open', day(5, 9))],
    airline: AIRLINE, assignedTo: null, createdAt: day(5, 9), updatedAt: day(5, 9),
  },
  {
    id: uuid(3), number: 'ARTS-000003', type: 'major_loss', status: 'settled',
    lossDate: day(8), registration: 'N789AV', location: 'Cartagena (CTG)',
    reporterName: 'Diana Torres', reporterEmail: 'diana.torres@airline.test',
    form: {
      fullName: 'Diana Torres', email: 'diana.torres@airline.test', phone: '+57 302 000 0000', time: '22:50',
      location: 'Cartagena (CTG)', description: 'Hangar door failure damaged the horizontal stabilizer during storm.',
      estimatedAmount: '940000',
    },
    attachments: [{ id: uuid(104), name: 'incident-report.pdf', sizeLabel: '1 KB', mimeType: 'application/pdf', url: '', isPhoto: false }],
    events: [ev('e5', 'open', day(8, 23)), ev('e6', 'inReview', day(9)), ev('e7', 'settled', day(12))],
    airline: AIRLINE, assignedTo: LUIS, createdAt: day(8, 23), updatedAt: day(12),
  },
  {
    id: uuid(4), number: 'ARTS-000004', type: 'incident', status: 'open',
    lossDate: day(10), registration: 'N321AV', location: 'Cali (CLO)',
    reporterName: 'Pedro Gomez', reporterEmail: 'pedro.gomez@airline.test',
    form: { fullName: 'Pedro Gomez', email: 'pedro.gomez@airline.test', time: '11:20', location: 'Cali (CLO)', description: 'Hail damage found during the walkaround.' },
    attachments: [],
    events: [ev('e8', 'open', day(10, 12))],
    airline: AIRLINE, assignedTo: ANA, createdAt: day(10, 12), updatedAt: day(10, 12),
  },
];

export const MOCK_CLAIMS: readonly MockClaim[] = SEED;
let claims: MockClaim[] = structuredClone(SEED);
let eventSeq = 100;

export function resetMockApi(): void {
  claims = structuredClone(SEED);
  eventSeq = 100;
}

const b64url = (o: object) => btoa(JSON.stringify(o)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
// Unsigned dummy JWT: the portal only decodes `exp` (useTokenRefresh).
const dummyJwt = () => `${b64url({ alg: 'none', typ: 'JWT' })}.${b64url({ sub: 'mock-user', exp: Math.floor(Date.now() / 1000) + 3600 })}.mock`;
const randomToken = () => Math.random().toString(36).slice(2) + Date.now().toString(36);

const MOCK_USER = { id: 'mock-user', email: 'qa@arts.test', firstName: 'QA', lastName: 'ARTS', role: 'SUPER_ADMIN' };

const json = (status: number, payload: unknown) =>
  new Response(JSON.stringify(payload), { status, headers: { 'Content-Type': 'application/json' } });
const err = (status: number, error: string) => json(status, { success: false, error });

const findClaim = (idOrNumber: string) => claims.find((c) => c.id === idOrNumber || c.number === idOrNumber);

/** Small delay so loading states (spinners) are visible in QA. */
const LATENCY_MS = 250;

export async function mockFetch(input: string, init: RequestInit = {}): Promise<Response> {
  await new Promise((r) => setTimeout(r, LATENCY_MS));
  const url = new URL(input, 'http://mock.local');
  const path = decodeURIComponent(url.pathname.replace(/^.*?\/api(?=\/)/, ''));
  const method = (init.method ?? 'GET').toUpperCase();
  const headers = new Headers(init.headers);

  // ---- auth (no token needed)
  if (path === '/auth/login' && method === 'POST') {
    return json(200, { success: true, data: { accessToken: dummyJwt(), refreshToken: `mock-refresh-${randomToken()}`, user: MOCK_USER } });
  }
  if (path === '/auth/refresh' && method === 'POST') return json(200, { success: true, data: { accessToken: dummyJwt(), user: MOCK_USER } });
  if (path === '/auth/logout') return json(200, { success: true });

  if (!headers.get('Authorization')?.startsWith('Bearer ')) return err(401, 'No token provided');

  if (path === '/airlines' && method === 'GET') return json(200, { success: true, data: [AIRLINE] });

  // ---- claims
  if (path === '/claims/agents' && method === 'GET') return json(200, { success: true, data: [ANA, LUIS, SARA], count: 3 });

  if (path === '/claims' && method === 'GET') {
    const q = url.searchParams;
    const page = Number(q.get('page') ?? 1);
    const pageSize = Number(q.get('pageSize') ?? 20);
    const text = (q.get('q') ?? '').toLowerCase();
    const type = q.get('type') === 'majorLoss' ? 'major_loss' : q.get('type');
    const [agent, from, to] = ['assignedTo', 'dateFrom', 'dateTo'].map((k) => q.get(k));
    const lossDay = (c: MockClaim) => c.lossDate?.slice(0, 10) ?? '';
    const rows = claims.filter((c) =>
      (!agent || matchesAgent(c, agent)) &&
      (!from || lossDay(c) >= from) && (!to || lossDay(c) <= to) &&
      (!q.get('airlineId') || c.airline?.id === q.get('airlineId')) &&
      (!q.get('status') || c.status === q.get('status')) &&
      (!type || c.type === type) &&
      (!text || [c.number, c.registration, c.reporterName, c.location].some((v) => v?.toLowerCase().includes(text))));
    return json(200, {
      success: true, data: rows.slice((page - 1) * pageSize, page * pageSize),
      count: rows.length, page, pageSize, totalPages: Math.max(1, Math.ceil(rows.length / pageSize)),
    });
  }

  const urlMatch = path.match(/^\/claims\/([^/]+)\/attachments\/([^/]+)\/url$/);
  if (urlMatch && method === 'GET') {
    const attachment = findClaim(urlMatch[1])?.attachments.find((a) => a.id === urlMatch[2]);
    if (!attachment) return err(404, 'Attachment not found');
    const expires = Date.now() + 60_000; // short-lived, like the real signed URL
    return json(200, { success: true, data: { url: `/mock-files/${attachment.name}?token=${randomToken()}&expires=${expires}`, expiresAt: new Date(expires).toISOString() } });
  }

  const statusMatch = path.match(/^\/claims\/([^/]+)\/status$/);
  if (statusMatch && method === 'PATCH') {
    const claim = findClaim(statusMatch[1]);
    if (!claim) return err(404, 'Claim not found');
    // Same contract as the backend: { status, expectedStatus, note }; note is always internal.
    const { status, expectedStatus, note = null } = JSON.parse(String(init.body ?? '{}'));
    if (typeof status !== 'string') return err(400, 'status is required');
    if (expectedStatus !== claim.status) {
      return json(409, { success: false, error: 'The claim status changed since you read it', currentStatus: claim.status });
    }
    if (!allowedTransitions(claim.status).includes(status)) return err(400, `Transition ${claim.status} -> ${status} is not allowed`);
    if (typeof note === 'string' && note.length > INTERNAL_NOTE_MAX) return err(400, `note must be ${INTERNAL_NOTE_MAX} characters or fewer`);
    claim.status = status;
    claim.updatedAt = new Date().toISOString();
    claim.events.push(ev(`e${++eventSeq}`, status, claim.updatedAt, note || null));
    return json(200, { success: true, data: structuredClone(claim) });
  }

  const detailMatch = path.match(/^\/claims\/([^/]+)$/);
  if (detailMatch && method === 'GET') {
    const claim = findClaim(detailMatch[1]);
    return claim ? json(200, { success: true, data: structuredClone(claim) }) : err(404, 'Claim not found');
  }

  // ---- anything else on the dashboard: empty list
  return json(200, { success: true, data: [], count: 0, page: 1, pageSize: 20, totalPages: 1 });
}
