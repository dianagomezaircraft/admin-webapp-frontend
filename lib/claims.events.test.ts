import { describe, expect, it, vi } from 'vitest';

const fetchWithAuth = vi.fn();
vi.mock('./auth', () => ({ fetchWithAuth }));
vi.mock('./supabase', () => ({ supabase: {} }));

const { claimsService } = await import('./claims');

const backendClaim = {
  id: 'u1', number: 'ARTS-000002', type: 'incident', status: 'inReview', form: {}, attachments: [], airline: null,
  events: [
    { id: 'e2', fromStatus: 'open', toStatus: 'inReview', title: 'In review', createdAt: '2026-12-18T13:47:51Z', createdByUser: { firstName: 'Super', lastName: 'Admin' }, internalNote: { body: 'nota' } },
    { id: 'e1', fromStatus: null, toStatus: 'open', title: 'Claim received', createdAt: '2026-12-18T13:43:27Z', createdByUser: { firstName: 'Emma', lastName: 'Test' }, internalNote: null },
  ],
};

describe('backend events -> history shape', () => {
  it('maps toStatus, createdByUser and internalNote', async () => {
    fetchWithAuth.mockResolvedValue({ ok: true, status: 200, json: async () => ({ data: backendClaim }) });
    const claim = await claimsService.getById('u1');
    const [last, first] = claim!.events;
    expect(last).toMatchObject({ status: 'inReview', note: 'nota', internal: true, actor: { firstName: 'Super' } });
    expect(first).toMatchObject({ status: 'open', note: null, internal: false, actor: { firstName: 'Emma' } });
  });

  it('airline events without internal data stay without status, note or internal flag', async () => {
    const airline = { ...backendClaim, events: [{ id: 'e1', title: 'Claim received', createdAt: '2026-12-18T13:43:27Z', toVisibleStatus: { code: 'received' } }] };
    fetchWithAuth.mockResolvedValue({ ok: true, status: 200, json: async () => ({ data: airline }) });
    const [e] = (await claimsService.getById('u1'))!.events;
    expect(e).toMatchObject({ status: null, note: null, internal: false });
  });
});
