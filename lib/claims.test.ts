import { afterEach, describe, expect, it, vi } from 'vitest';

const fetchWithAuth = vi.fn();
vi.mock('./auth', () => ({ fetchWithAuth }));
vi.mock('./supabase', () => ({ supabase: {} }));

const { claimsService } = await import('./claims');

afterEach(() => fetchWithAuth.mockReset());

describe('claimsService.updateStatus', () => {
  it('PATCHes /claims/:id/status with { status, expectedStatus }', async () => {
    fetchWithAuth.mockResolvedValue({ ok: true, status: 200, json: async () => ({ data: { status: 'inReview' } }) });
    expect(await claimsService.updateStatus('abc', 'inReview', 'open')).toBe('inReview');
    const [url, opts] = fetchWithAuth.mock.calls[0];
    expect(url).toMatch(/\/claims\/abc\/status$/);
    expect(opts.method).toBe('PATCH');
    expect(JSON.parse(opts.body)).toEqual({ status: 'inReview', expectedStatus: 'open' });
  });

  it('returns null when the response has no claim', async () => {
    fetchWithAuth.mockResolvedValue({ ok: true, status: 200, json: async () => ({ success: true }) });
    expect(await claimsService.updateStatus('abc', 'inReview', 'open')).toBeNull();
  });

  it('throws the server message on error', async () => {
    fetchWithAuth.mockResolvedValue({ ok: false, status: 403, json: async () => ({ message: 'Forbidden' }) });
    await expect(claimsService.updateStatus('abc', 'inReview', 'open')).rejects.toThrow('Forbidden');
  });

  it('reads the swagger error string', async () => {
    fetchWithAuth.mockResolvedValue({ ok: false, status: 400, json: async () => ({ error: 'Validation failed' }) });
    await expect(claimsService.updateStatus('abc', 'closed', 'open')).rejects.toThrow('Validation failed');
  });

  it('throws ClaimStatusConflictError on 409 and keeps currentStatus', async () => {
    fetchWithAuth.mockResolvedValue({
      ok: false,
      status: 409,
      json: async () => ({ currentStatus: 'inReview', error: 'Conflict' }),
    });
    await expect(claimsService.updateStatus('abc', 'settled', 'open')).rejects.toMatchObject({
      name: 'ClaimStatusConflictError',
      currentStatus: 'inReview',
    });
  });
});
