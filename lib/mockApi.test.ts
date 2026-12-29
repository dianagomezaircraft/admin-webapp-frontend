import { beforeEach, describe, expect, it } from 'vitest';
import { MOCK_CLAIMS, mockFetch, resetMockApi } from './mockApi';

const API = 'http://localhost:3001/api';
let token = '';

const call = (path: string, init: RequestInit = {}, auth = true) =>
  mockFetch(`${API}${path}`, { ...init, headers: { ...(init.headers ?? {}), ...(auth ? { Authorization: `Bearer ${token}` } : {}) } });
const body = async (r: Response) => r.json();
const body_ = body;

beforeEach(async () => {
  resetMockApi();
  const r = await mockFetch(`${API}/auth/login`, { method: 'POST', body: JSON.stringify({ email: 'qa@arts.test', password: 'x' }) });
  token = (await body(r)).data.accessToken;
});

describe('mock API: auth', () => {
  it('login accepts any credentials and returns an ARTS (SUPER_ADMIN) user with a JWT that expires in the future', async () => {
    const r = await mockFetch(`${API}/auth/login`, { method: 'POST', body: JSON.stringify({ email: 'qa@arts.test', password: 'x' }) });
    const { success, data } = await body(r);
    expect(success).toBe(true);
    expect(data.user.role).toBe('SUPER_ADMIN');
    expect(data.refreshToken).toBeTruthy();
    const exp = JSON.parse(atob(data.accessToken.split('.')[1])).exp * 1000;
    expect(exp).toBeGreaterThan(Date.now());
  });

  it('refresh returns a new access token', async () => {
    const r = await mockFetch(`${API}/auth/refresh`, { method: 'POST', body: JSON.stringify({ refreshToken: 'r' }) });
    expect((await body(r)).data.accessToken).toBeTruthy();
  });

  it('claims endpoints need the bearer token, like the real API (error in the "error" field)', async () => {
    const r = await call('/claims/ARTS-000001', {}, false);
    expect(r.status).toBe(401);
    expect((await body(r)).error).toBeTruthy();
  });
});

describe('mock API: claims', () => {
  it('lists claims with the backend paging shape and filters by status', async () => {
    const all = await body(await call('/claims?page=1&pageSize=20'));
    expect(all).toMatchObject({ success: true, page: 1, pageSize: 20, count: MOCK_CLAIMS.length, totalPages: 1 });
    const open = await body(await call('/claims?status=open'));
    expect(open.data.length).toBeGreaterThan(0);
    expect(open.data.every((c: { status: string }) => c.status === 'open')).toBe(true);
  });

  it('gets a claim by readable number or UUID; it has several attachments and client form fields', async () => {
    const byNumber = (await body(await call('/claims/ARTS-000001'))).data;
    const byId = (await body(await call(`/claims/${byNumber.id}`))).data;
    expect(byId.number).toBe('ARTS-000001');
    expect(byNumber.attachments.length).toBeGreaterThanOrEqual(2);
    expect(Object.keys(byNumber.form).length).toBeGreaterThan(5);
    // Signed URLs are never sent with the claim.
    expect(byNumber.attachments.every((a: { url: unknown }) => !a.url)).toBe(true);
  });

  it('has a claim without attachments', async () => {
    const list = (await body(await call('/claims'))).data as { attachments: unknown[] }[];
    expect(list.some((c) => c.attachments.length === 0)).toBe(true);
  });

  it('returns 404 for an unknown claim', async () => {
    expect((await call('/claims/ARTS-999999')).status).toBe(404);
    expect((await call('/claims/00000000-0000-0000-0000-000000000000')).status).toBe(404);
  });

  it('signs a fresh attachment URL on every request, pointing at the dummy file', async () => {
    const claim = (await body(await call('/claims/ARTS-000001'))).data;
    const a = claim.attachments[0];
    const u1 = (await body(await call(`/claims/${claim.id}/attachments/${a.id}/url`))).data.url as string;
    const u2 = (await body(await call(`/claims/${claim.id}/attachments/${a.id}/url`))).data.url as string;
    expect(u1).toMatch(/^\/mock-files\/[\w.-]+\?token=\w+&expires=\d+$/);
    expect(u1).not.toBe(u2);
    expect((await call(`/claims/${claim.id}/attachments/nope/url`)).status).toBe(404);
  });

  const patch = (id: string, body: object) => call(`/claims/${id}/status`, { method: 'PATCH', body: JSON.stringify(body) });

  it('PATCH with a wrong or missing expectedStatus -> 409 with the real currentStatus', async () => {
    for (const body of [{ status: 'settled', expectedStatus: 'open' }, { status: 'settled' }]) {
      const r = await patch('ARTS-000001', body);
      expect(r.status).toBe(409);
      expect(await body_(r)).toMatchObject({ success: false, currentStatus: 'inReview' });
    }
  });

  it('PATCH rejects a transition the backend does not allow', async () => {
    expect((await patch('ARTS-000002', { status: 'closed', expectedStatus: 'open' })).status).toBe(400);
  });

  it('a note over 2000 characters is rejected', async () => {
    expect((await patch('ARTS-000001', { status: 'settled', expectedStatus: 'inReview', note: 'x'.repeat(2001) })).status).toBe(400);
  });

  it('PATCH status changes the status and stores the note as an internal event', async () => {
    const r = await patch('ARTS-000001', { status: 'awaitingYou', expectedStatus: 'inReview', note: 'QA note' });
    expect((await body(r)).data.status).toBe('awaitingYou');
    const claim = (await body(await call('/claims/ARTS-000001'))).data;
    expect(claim.status).toBe('awaitingYou');
    // Same shape as the real backend: the note comes in internalNote.body.
    expect(claim.events.at(-1)).toMatchObject({ status: 'awaitingYou', internalNote: { body: 'QA note' } });
  });

  it('answers other dashboard endpoints with an empty success list', async () => {
    expect(await body(await call('/manuals'))).toMatchObject({ success: true, data: [] });
  });
});

describe('mock API: claims by agent', () => {
  const numbers = async (qs: string) => (await body(await call(`/claims?${qs}`))).data.map((c: { number: string }) => c.number);

  it('filters by agent and unassigned, combined with the status', async () => {
    const agents = (await body(await call('/claims/agents'))).data as { id: string; name: string }[];
    const id = (name: string) => agents.find((a) => a.name === name)!.id;
    expect(await numbers(`assignedTo=${id('Ana Agent')}`)).toEqual(['ARTS-000001', 'ARTS-000004']);
    expect(await numbers(`assignedTo=${id('Ana Agent')}&status=open`)).toEqual(['ARTS-000004']);
    expect(await numbers(`assignedTo=${id('Sara Agent')}`)).toEqual([]);
    expect(await numbers('assignedTo=unassigned')).toEqual(['ARTS-000002']);
  });
});
