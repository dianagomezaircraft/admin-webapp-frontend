import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('./auth', () => ({ fetchWithAuth: vi.fn() }));
vi.mock('./supabase', () => ({ supabase: {} }));
vi.stubEnv('NEXT_PUBLIC_CLAIMS_MOCK', 'true');

const { claimsService, StatusConflictError } = await import('./claims');

afterEach(() => vi.restoreAllMocks());

describe('demo mode', () => {
  it('lists, filters and opens by number', async () => {
    expect((await claimsService.list({ page: 1, pageSize: 20 })).count).toBe(6);
    const open = await claimsService.list({ page: 1, pageSize: 20, status: 'open' });
    expect(open.count).toBe(2);
    expect((await claimsService.getById(open.data[0].number))?.id).toBe(open.data[0].id);
  });

  it('changes status once, and answers 409 to a stale change', async () => {
    const body = { status: 'inReview', expectedStatus: 'open', note: null };
    expect(await claimsService.updateStatus('demo-1', body)).toBe('inReview');
    expect((await claimsService.getById('demo-1'))?.events).toHaveLength(2);
    await expect(claimsService.updateStatus('demo-1', body)).rejects.toBeInstanceOf(StatusConflictError);
  });

  it('creates a claim without touching Storage', async () => {
    const attachments = await claimsService.uploadAttachments({ photos: [new File(['x'], 'a.jpg', { type: 'image/jpeg' })], other_files: [] }, 'req');
    const created = await claimsService.create({ type: 'major_loss', data: { company: 'demo-zz', reporter_name: 'Carlos Mendoza', email: 'c@example.com', incident_datetime: '2026-12-01T10:30' }, attachments }, 'req');
    expect(created.number).toBe('ZZ-TMP2-0001');
    expect(created.form.fullName).toBe('Carlos Mendoza');
    expect(created.attachments).toHaveLength(1);
  });
});
