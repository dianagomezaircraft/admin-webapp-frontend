import { afterEach, describe, expect, it, vi } from 'vitest';

const fetchWithAuth = vi.fn();
vi.mock('./auth', () => ({ fetchWithAuth }));
vi.mock('./supabase', () => ({ supabase: {} }));

const { claimsService } = await import('./claims');

afterEach(() => fetchWithAuth.mockReset());

describe('claimsService.updateStatus', () => {
  it('PATCHes /claims/:id/status with { status }', async () => {
    fetchWithAuth.mockResolvedValue({ ok: true, json: async () => ({ data: { status: 'closed' } }) });
    expect(await claimsService.updateStatus('abc', 'closed')).toBe('closed');
    const [url, opts] = fetchWithAuth.mock.calls[0];
    expect(url).toMatch(/\/claims\/abc\/status$/);
    expect(opts.method).toBe('PATCH');
    expect(JSON.parse(opts.body)).toEqual({ status: 'closed' });
  });

  it('returns null when the response has no claim', async () => {
    fetchWithAuth.mockResolvedValue({ ok: true, json: async () => ({ success: true }) });
    expect(await claimsService.updateStatus('abc', 'closed')).toBeNull();
  });

  it('throws the server message on error', async () => {
    fetchWithAuth.mockResolvedValue({ ok: false, json: async () => ({ message: 'Forbidden' }) });
    await expect(claimsService.updateStatus('abc', 'closed')).rejects.toThrow('Forbidden');
  });
});
