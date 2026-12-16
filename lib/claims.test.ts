import { afterEach, describe, expect, it, vi } from 'vitest';

const fetchWithAuth = vi.fn();
vi.mock('./auth', () => ({ fetchWithAuth }));
vi.mock('./supabase', () => ({ supabase: {} }));

const { claimsService } = await import('./claims');

afterEach(() => fetchWithAuth.mockReset());

describe('claimsService.updateStatus', () => {
  const normal = { status: 'closed', note: null, internal: false };

  it('PATCHes /claims/:id/status with { status, note, internal }', async () => {
    fetchWithAuth.mockResolvedValue({ ok: true, json: async () => ({ data: { status: 'closed' } }) });
    expect(await claimsService.updateStatus('abc', normal)).toBe('closed');
    const [url, opts] = fetchWithAuth.mock.calls[0];
    expect(url).toMatch(/\/claims\/abc\/status$/);
    expect(opts.method).toBe('PATCH');
    expect(JSON.parse(opts.body)).toEqual(normal);
  });

  it('returns null when the response has no claim', async () => {
    fetchWithAuth.mockResolvedValue({ ok: true, json: async () => ({ success: true }) });
    expect(await claimsService.updateStatus('abc', normal)).toBeNull();
  });

  it('throws the server message on error', async () => {
    fetchWithAuth.mockResolvedValue({ ok: false, json: async () => ({ message: 'Forbidden' }) });
    await expect(claimsService.updateStatus('abc', normal)).rejects.toThrow('Forbidden');
  });

  it('sends an internal note as typed', async () => {
    fetchWithAuth.mockResolvedValue({ ok: true, json: async () => ({ data: { status: 'inReview' } }) });
    const body = { status: 'inReview', note: 'check engine logs', internal: true };
    expect(await claimsService.updateStatus('abc', body)).toBe('inReview');
    expect(JSON.parse(fetchWithAuth.mock.calls[0][1].body)).toEqual(body);
  });
});
