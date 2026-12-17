import { afterEach, describe, expect, it, vi } from 'vitest';

const fetchWithAuth = vi.fn();
vi.mock('./auth', () => ({ fetchWithAuth }));
vi.mock('./supabase', () => ({ supabase: {} }));

const { claimsService, StatusConflictError } = await import('./claims');

afterEach(() => fetchWithAuth.mockReset());

describe('claimsService.updateStatus', () => {
  const body = { status: 'closed', expectedStatus: 'inReview', note: null };

  it('PATCHes /claims/:id/status with exactly { status, expectedStatus, note }', async () => {
    fetchWithAuth.mockResolvedValue({ ok: true, json: async () => ({ data: { status: 'closed' } }) });
    expect(await claimsService.updateStatus('abc', body)).toBe('closed');
    const [url, opts] = fetchWithAuth.mock.calls[0];
    expect(url).toMatch(/\/claims\/abc\/status$/);
    expect(opts.method).toBe('PATCH');
    expect(JSON.parse(opts.body)).toEqual(body);
  });

  it('sends the note in the same request as the status (atomic)', async () => {
    fetchWithAuth.mockResolvedValue({ ok: true, json: async () => ({ data: { status: 'closed' } }) });
    await claimsService.updateStatus('abc', { ...body, note: 'check engine logs' });
    expect(fetchWithAuth).toHaveBeenCalledTimes(1);
    expect(JSON.parse(fetchWithAuth.mock.calls[0][1].body).note).toBe('check engine logs');
  });

  it('returns null when the response has no claim', async () => {
    fetchWithAuth.mockResolvedValue({ ok: true, json: async () => ({ success: true }) });
    expect(await claimsService.updateStatus('abc', body)).toBeNull();
  });

  it('throws the server message on error', async () => {
    fetchWithAuth.mockResolvedValue({ ok: false, status: 403, json: async () => ({ error: 'Forbidden' }) });
    await expect(claimsService.updateStatus('abc', body)).rejects.toThrow('Forbidden');
  });

  it.each([
    { success: false, error: 'Status changed', currentStatus: 'settled' },
    { success: false, error: 'Status changed', data: { currentStatus: 'settled' } },
  ])('409 -> StatusConflictError with the real current status %#', async (json) => {
    fetchWithAuth.mockResolvedValue({ ok: false, status: 409, json: async () => json });
    const err = await claimsService.updateStatus('abc', body).catch((e) => e);
    expect(err).toBeInstanceOf(StatusConflictError);
    expect(err.currentStatus).toBe('settled');
  });
});

describe('claimsService.getAttachmentUrl', () => {
  const ok = (json: unknown) => ({ ok: true, json: async () => json });

  it('GETs /claims/:id/attachments/:attachmentId/url and returns data.url', async () => {
    fetchWithAuth.mockResolvedValue(ok({ data: { url: 'https://s/1' } }));
    expect(await claimsService.getAttachmentUrl('c 1', 'a1')).toBe('https://s/1');
    const [url, opts] = fetchWithAuth.mock.calls[0];
    expect(url).toMatch(/\/claims\/c%201\/attachments\/a1\/url$/);
    expect(opts?.method ?? 'GET').toBe('GET');
  });

  it.each([{ data: { signedUrl: 'https://s/2' } }, { url: 'https://s/2' }])('accepts other URL shapes %#', async (json) => {
    fetchWithAuth.mockResolvedValue(ok(json));
    expect(await claimsService.getAttachmentUrl('c', 'a')).toBe('https://s/2');
  });

  it('requests a new URL on every call (never cached)', async () => {
    fetchWithAuth.mockResolvedValueOnce(ok({ data: { url: 'https://s/old' } })).mockResolvedValueOnce(ok({ data: { url: 'https://s/new' } }));
    await claimsService.getAttachmentUrl('c', 'a');
    expect(await claimsService.getAttachmentUrl('c', 'a')).toBe('https://s/new');
    expect(fetchWithAuth).toHaveBeenCalledTimes(2);
  });

  it('throws when the response has no URL', async () => {
    fetchWithAuth.mockResolvedValue(ok({ data: {} }));
    await expect(claimsService.getAttachmentUrl('c', 'a')).rejects.toThrow('Download link unavailable');
  });

  it('throws the server message on error', async () => {
    fetchWithAuth.mockResolvedValue({ ok: false, json: async () => ({ message: 'Expired' }) });
    await expect(claimsService.getAttachmentUrl('c', 'a')).rejects.toThrow('Expired');
  });
});

describe('backend error format', () => {
  it('shows the backend "error" field (the real API uses it instead of "message")', async () => {
    fetchWithAuth.mockResolvedValue({ ok: false, json: async () => ({ success: false, error: 'Claims module is disabled' }) });
    await expect(claimsService.getById('abc')).rejects.toThrow('Claims module is disabled');
  });
});
