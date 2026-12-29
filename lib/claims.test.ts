import { afterEach, describe, expect, it, vi } from 'vitest';

const fetchWithAuth = vi.fn();
vi.mock('./auth', () => ({ fetchWithAuth }));
vi.mock('./supabase', () => ({ supabase: {} }));

const { claimsService, StatusConflictError } = await import('./claims');

afterEach(() => fetchWithAuth.mockReset());

describe('claimsService.updateStatus', () => {
  const normal = { status: 'closed', expectedStatus: 'inReview', note: null };

  it('PATCHes /claims/:id/status with { status, expectedStatus, note }', async () => {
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

  it('409 throws StatusConflictError carrying the real currentStatus', async () => {
    fetchWithAuth.mockResolvedValue({ ok: false, status: 409, json: async () => ({ message: 'Conflict', currentStatus: 'settled' }) });
    const err = await claimsService.updateStatus('abc', normal).catch((e) => e);
    expect(err).toBeInstanceOf(StatusConflictError);
    expect(err.currentStatus).toBe('settled');
  });

  it('409 with an unreadable body still throws StatusConflictError (currentStatus null)', async () => {
    fetchWithAuth.mockResolvedValue({ ok: false, status: 409, json: async () => { throw new Error('no json'); } });
    const err = await claimsService.updateStatus('abc', normal).catch((e) => e);
    expect(err).toBeInstanceOf(StatusConflictError);
    expect(err.currentStatus).toBeNull();
  });

  it('a 500 is a plain Error, not a conflict', async () => {
    fetchWithAuth.mockResolvedValue({ ok: false, status: 500, json: async () => ({ message: 'Boom' }) });
    const err = await claimsService.updateStatus('abc', normal).catch((e) => e);
    expect(err).not.toBeInstanceOf(StatusConflictError);
    expect(err.message).toBe('Boom');
  });

  it('sends an internal note as typed', async () => {
    fetchWithAuth.mockResolvedValue({ ok: true, json: async () => ({ data: { status: 'inReview' } }) });
    const body = { status: 'inReview', expectedStatus: 'open', note: 'check engine logs' };
    expect(await claimsService.updateStatus('abc', body)).toBe('inReview');
    expect(JSON.parse(fetchWithAuth.mock.calls[0][1].body)).toEqual(body);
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

describe('claimsService.updateStatus swagger errors', () => {
  const body = { status: 'inReview', expectedStatus: 'open', note: null };

  it('reads the swagger error string', async () => {
    fetchWithAuth.mockResolvedValue({ ok: false, status: 400, json: async () => ({ error: 'Validation failed' }) });
    await expect(claimsService.updateStatus('abc', body)).rejects.toThrow('Validation failed');
  });

  it('reads currentStatus from a nested 409 body', async () => {
    fetchWithAuth.mockResolvedValue({
      ok: false,
      status: 409,
      json: async () => ({ error: 'Conflict', data: { currentStatus: 'inReview' } }),
    });
    const err = await claimsService.updateStatus('abc', body).catch((e) => e);
    expect(err).toBeInstanceOf(StatusConflictError);
    expect(err.currentStatus).toBe('inReview');
  });
});

describe('claimsService.getMessages', () => {
  const msg = (id: string, createdAt: string, extra = {}) => ({ id, direction: 'inbound', senderEmail: 'agent@arts.test', body: id, createdAt, ...extra });
  const ok = (data: unknown) => fetchWithAuth.mockResolvedValue({ ok: true, json: async () => ({ success: true, data }) });

  it('GETs /claims/:id/messages and returns them oldest first (ties by id)', async () => {
    ok([msg('c', '2026-12-28T10:00:00Z'), msg('b', '2026-12-27T10:00:00Z'), msg('a', '2026-12-27T05:00:00-05:00')]);
    expect((await claimsService.getMessages('abc')).map((m) => m.id)).toEqual(['a', 'b', 'c']);
    expect(fetchWithAuth.mock.calls[0][0]).toMatch(/\/claims\/abc\/messages$/);
  });

  it('delivery status: only delivered and failed are trusted, anything else is unknown', async () => {
    ok([
      msg('1', '2026-12-01T00:00:00Z', { deliveryStatus: 'delivered' }), msg('2', '2026-12-02T00:00:00Z', { deliveryStatus: 'failed' }),
      msg('3', '2026-12-03T00:00:00Z', { deliveryStatus: 'queued' }), msg('4', '2026-12-04T00:00:00Z'),
    ]);
    expect((await claimsService.getMessages('abc')).map((m) => m.deliveryStatus)).toEqual(['delivered', 'failed', null, null]);
  });

  it('throws on an error or an unexpected body, instead of looking like an empty conversation', async () => {
    fetchWithAuth.mockResolvedValue({ ok: false, status: 500, json: async () => ({ error: 'Boom' }) });
    await expect(claimsService.getMessages('abc')).rejects.toThrow('Boom');
    ok(undefined);
    await expect(claimsService.getMessages('abc')).rejects.toThrow('Unexpected messages response');
  });
});
