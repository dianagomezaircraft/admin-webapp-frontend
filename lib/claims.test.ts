import { afterEach, describe, expect, it, vi } from 'vitest';

const fetchWithAuth = vi.fn();
vi.mock('./auth', () => ({ fetchWithAuth }));
vi.mock('./supabase', () => ({ supabase: {} }));

const { claimsService, MessageError, StatusConflictError } = await import('./claims');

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

  it('409 throws StatusConflictError carrying the real currentStatus', async () => {
    fetchWithAuth.mockResolvedValue({ ok: false, status: 409, json: async () => ({ message: 'Conflict', currentStatus: 'settled' }) });
    const err = await claimsService.updateStatus('abc', body).catch((e) => e);
    expect(err).toBeInstanceOf(StatusConflictError);
    expect(err.currentStatus).toBe('settled');
  });

  it('409 with an unreadable body still throws StatusConflictError (currentStatus null)', async () => {
    fetchWithAuth.mockResolvedValue({ ok: false, status: 409, json: async () => { throw new Error('no json'); } });
    const err = await claimsService.updateStatus('abc', body).catch((e) => e);
    expect(err).toBeInstanceOf(StatusConflictError);
    expect(err.currentStatus).toBeNull();
  });

  it('a 500 is a plain Error, not a conflict', async () => {
    fetchWithAuth.mockResolvedValue({ ok: false, status: 500, json: async () => ({ message: 'Boom' }) });
    const err = await claimsService.updateStatus('abc', body).catch((e) => e);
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

describe('backend error format', () => {
  it('shows the backend "error" field (the real API uses it instead of "message")', async () => {
    fetchWithAuth.mockResolvedValue({ ok: false, json: async () => ({ success: false, error: 'Claims module is disabled' }) });
    await expect(claimsService.getById('abc')).rejects.toThrow('Claims module is disabled');
  });
});

describe('internal note shape returned by the real backend (events[].internalNote.body)', () => {
  const claimWith = (events: unknown[]) => ({ ok: true, status: 200, json: async () => ({ data: { id: 'c1', type: 'incident', events } }) });

  it('getById exposes internalNote.body as the event note, marked internal', async () => {
    fetchWithAuth.mockResolvedValue(claimWith([
      { id: 'e1', status: 'awaitingYou', title: '', createdAt: '2026-12-18T13:40:00Z', internalNote: { body: 'NOTA-04 contexto interno' } },
    ]));
    const claim = await claimsService.getById('c1');
    expect(claim?.events[0]).toMatchObject({ note: 'NOTA-04 contexto interno', internal: true });
  });

  it('keeps events without a note as they are, and an existing note field wins', async () => {
    fetchWithAuth.mockResolvedValue(claimWith([
      { id: 'e1', status: 'open', title: 'Claim received', createdAt: '2026-12-18T10:00:00Z', internalNote: null },
      { id: 'e2', status: 'inReview', title: '', createdAt: '2026-12-18T11:00:00Z', note: 'legacy', internal: true },
    ]));
    const claim = await claimsService.getById('c1');
    expect(claim?.events[0]).toMatchObject({ note: null, internal: false });
    expect(claim?.events[1]).toMatchObject({ note: 'legacy', internal: true });
  });

  it('list normalizes events the same way', async () => {
    fetchWithAuth.mockResolvedValue({ ok: true, json: async () => ({ data: [{ id: 'c1', type: 'incident', events: [{ id: 'e1', status: 'settled', title: '', createdAt: 'x', internalNote: { body: 'n' } }] }] }) });
    const { data } = await claimsService.list({ page: 1, pageSize: 20 });
    expect(data[0].events[0]).toMatchObject({ note: 'n', internal: true });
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
    expect(fetchWithAuth).toHaveBeenCalledTimes(1);
    expect(fetchWithAuth.mock.calls[0][0]).toMatch(/\/claims\/abc\/messages\?limit=50$/);
  });

  const page = (data: unknown, more: object) => ({ ok: true, json: async () => ({ success: true, data, ...more }) });

  it('follows nextCursor until hasMore is false and joins the pages, without repeating a message', async () => {
    fetchWithAuth
      .mockResolvedValueOnce(page([msg('d', '2026-12-04T00:00:00Z'), msg('c', '2026-12-03T00:00:00Z')], { hasMore: true, nextCursor: 'c/1' }))
      .mockResolvedValueOnce(page([msg('c', '2026-12-03T00:00:00Z'), msg('b', '2026-12-02T00:00:00Z')], { hasMore: true, nextCursor: 'b' }))
      .mockResolvedValueOnce(page([msg('a', '2026-12-01T00:00:00Z')], { hasMore: false, nextCursor: null }));
    expect((await claimsService.getMessages('abc')).map((m) => m.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(fetchWithAuth.mock.calls.map(([url]) => new URL(url, 'http://x').searchParams.get('before'))).toEqual([null, 'c/1', 'b']);
  });

  it('throws if a page fails or the cursor is missing or repeated, instead of showing half a conversation', async () => {
    const first = page([msg('b', '2026-12-02T00:00:00Z')], { hasMore: true, nextCursor: 'b' });
    fetchWithAuth.mockResolvedValueOnce(first).mockResolvedValueOnce({ ok: false, status: 500, json: async () => ({ error: 'Boom' }) });
    await expect(claimsService.getMessages('abc')).rejects.toThrow('Boom');
    fetchWithAuth.mockResolvedValueOnce(page([], { hasMore: true, nextCursor: null }));
    await expect(claimsService.getMessages('abc')).rejects.toThrow('Unexpected messages response');
    fetchWithAuth.mockResolvedValueOnce(first).mockResolvedValueOnce(first);
    await expect(claimsService.getMessages('abc')).rejects.toThrow('Unexpected messages response');
  });

  it('status: the four agreed values are kept, anything else is unknown', async () => {
    ok([
      msg('1', '2026-12-01T00:00:00Z', { status: 'sending' }), msg('2', '2026-12-02T00:00:00Z', { status: 'sent' }),
      msg('3', '2026-12-03T00:00:00Z', { status: 'delivered' }), msg('4', '2026-12-04T00:00:00Z', { status: 'failed' }),
      msg('5', '2026-12-05T00:00:00Z', { status: 'queued' }), msg('6', '2026-12-06T00:00:00Z'),
    ]);
    expect((await claimsService.getMessages('abc')).map((m) => m.status)).toEqual(['sending', 'sent', 'delivered', 'failed', null, null]);
  });

  it('throws on an error or an unexpected body, instead of looking like an empty conversation', async () => {
    fetchWithAuth.mockResolvedValue({ ok: false, status: 500, json: async () => ({ error: 'Boom' }) });
    await expect(claimsService.getMessages('abc')).rejects.toThrow('Boom');
    ok(undefined);
    await expect(claimsService.getMessages('abc')).rejects.toThrow('Unexpected messages response');
  });
});

// Claim messages (C2-E3.1). POST and retry are PROPOSED (not in the backend Swagger); GET exists.
describe('claim messages', () => {
  const res = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
  const sent = { id: 'm1', body: 'Hello', status: 'sent', attempts: 1, maxAttempts: 3, createdAt: '2026-12-29T10:00:00Z' };
  const failure = (p: Promise<unknown>) => p.then(() => { throw new Error('should have failed'); }, (e) => e);

  it('POSTs the body with the Idempotency-Key header', async () => {
    fetchWithAuth.mockResolvedValue(res(201, { success: true, data: sent }));
    expect(await claimsService.sendMessage('uuid-1', 'Hello', 'key-1')).toEqual(sent);
    const [url, opts] = fetchWithAuth.mock.calls[0];
    expect(url).toMatch(/\/claims\/uuid-1\/messages$/);
    expect(opts).toEqual({ method: 'POST', headers: { 'Idempotency-Key': 'key-1' }, body: JSON.stringify({ body: 'Hello' }) });
  });

  it.each([
    [403, {}, 'forbidden'],
    [404, {}, 'forbidden'],
    [400, {}, 'validation'],
    [422, {}, 'validation'],
    [500, {}, 'unknown'],
    [502, {}, 'unknown'], // a gateway error without a saved message
    [200, { success: true }, 'unknown'],
  ])('%i %o -> %s', async (status, payload, code) => {
    fetchWithAuth.mockResolvedValue(res(status, payload));
    const err = await failure(claimsService.sendMessage('uuid-1', 'Hello', 'key-1'));
    expect(err).toBeInstanceOf(MessageError);
    expect(err.code).toBe(code);
  });

  it.each([502, 200])('email failure (%i) keeps the id of the saved message', async (status) => {
    fetchWithAuth.mockResolvedValue(res(status, { data: { id: 'm9', status: 'failed' } }));
    const err = await failure(claimsService.sendMessage('uuid-1', 'Hello', 'key-1'));
    expect(err.code).toBe('emailFailed');
    expect(err.messageId).toBe('m9');
  });

  it('a request that never gets an answer is a network error', async () => {
    fetchWithAuth.mockRejectedValue(new TypeError('Failed to fetch'));
    expect((await failure(claimsService.sendMessage('uuid-1', 'Hello', 'key-1'))).code).toBe('network');
  });

  it('retry POSTs to the message retry path', async () => {
    fetchWithAuth.mockResolvedValue(res(200, { data: sent }));
    expect(await claimsService.retryMessage('uuid-1', 'm1')).toEqual(sent);
    const [url, opts] = fetchWithAuth.mock.calls[0];
    expect(url).toMatch(/\/claims\/uuid-1\/messages\/m1\/retry$/);
    expect(opts.method).toBe('POST');
  });

  it('fills attempts and maxAttempts when missing and keeps the server canRetry', async () => {
    fetchWithAuth.mockResolvedValue(res(200, { data: [
      { id: 'm1', body: 'a', status: 'failed', createdAt: 'x' },
      { id: 'm2', body: 'b', status: 'failed', createdAt: 'x', attempts: 2, maxAttempts: 5, canRetry: false, failureReason: 'Mailbox full' },
    ] }));
    const [bare, full] = await claimsService.listMessages('uuid-1');
    expect([bare.attempts, bare.maxAttempts, bare.canRetry]).toEqual([1, 3, undefined]);
    expect([full.attempts, full.maxAttempts, full.canRetry, full.failureReason]).toEqual([2, 5, false, 'Mailbox full']);
  });

  it('retry 409 -> notRetryable with the current message', async () => {
    fetchWithAuth.mockResolvedValue(res(409, { error: 'Already delivered', data: { ...sent, status: 'delivered' } }));
    const err = await failure(claimsService.retryMessage('uuid-1', 'm1'));
    expect(err).toBeInstanceOf(MessageError);
    expect(err.code).toBe('notRetryable');
    expect(err.current).toEqual({ ...sent, status: 'delivered' });
  });

  it.each([403, 404])('retry %i -> forbidden', async (status) => {
    fetchWithAuth.mockResolvedValue(res(status, {}));
    expect((await failure(claimsService.retryMessage('uuid-1', 'm1'))).code).toBe('forbidden');
  });

  it('lists the messages of the claim', async () => {
    fetchWithAuth.mockResolvedValue(res(200, { success: true, data: [sent] }));
    expect(await claimsService.listMessages('uuid-1')).toEqual([sent]);
    expect(fetchWithAuth.mock.calls[0][0]).toMatch(/\/claims\/uuid-1\/messages$/);
  });

  it('an unexpected list shape fails instead of looking empty', async () => {
    fetchWithAuth.mockResolvedValue(res(200, { data: { items: [] } }));
    expect((await failure(claimsService.listMessages('uuid-1'))).code).toBe('unknown');
  });
});

// Airline users get `visibleStatus` only: `status` is "Returned to ARTS only" (backend Swagger).
describe('claims without internal status (airline users)', () => {
  const res = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
  const claim = (code?: string) => ({
    id: 'u1', type: 'incident',
    ...(code && { visibleStatus: { code, label: 'x' } }),
  });

  it.each([
    ['received', 'open'],
    ['in_review', 'inReview'],
    ['awaiting_you', 'awaitingYou'],
    ['settled', 'settled'],
    [undefined, 'unknown'],
  ])('visibleStatus %s -> %s', async (code, status) => {
    fetchWithAuth.mockResolvedValue(res({ data: claim(code) }));
    const got = await claimsService.getById('u1');
    expect(got?.status).toBe(status);
  });

  it('the list is mapped too', async () => {
    fetchWithAuth.mockResolvedValue(res({ data: [claim('received')], count: 1, page: 1, pageSize: 20, totalPages: 1 }));
    expect((await claimsService.list({ page: 1, pageSize: 20 })).data[0].status).toBe('open');
  });
});
