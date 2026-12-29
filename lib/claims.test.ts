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

describe('claimsService.countsByStatus', () => {
  it('reads one total per status, with the same filters and a tiny page', async () => {
    const totals: Record<string, number> = { open: 3, settled: 2 };
    fetchWithAuth.mockImplementation(async (url: string) => {
      const count = totals[new URL(url, 'http://x').searchParams.get('status')!] ?? 0;
      return { ok: true, json: async () => ({ success: true, data: [], count }) };
    });
    expect(await claimsService.countsByStatus({ airlineId: 'al1', dateFrom: '2026-12-01' }))
      .toEqual({ open: 3, inReview: 0, awaitingYou: 0, settled: 2, closed: 0 });
    expect(fetchWithAuth).toHaveBeenCalledTimes(5);
    for (const [url] of fetchWithAuth.mock.calls) expect(url).toMatch(/airlineId=al1&dateFrom=2026-12-01&status=\w+&page=1&pageSize=1$/);
  });

  it('fails as a whole instead of showing a wrong 0', async () => {
    fetchWithAuth.mockResolvedValue({ ok: true, json: async () => ({ success: true, data: [] }) });
    await expect(claimsService.countsByStatus({})).rejects.toThrow('Unexpected claims response');
    fetchWithAuth.mockResolvedValue({ ok: false, status: 500, json: async () => ({ error: 'Boom' }) });
    await expect(claimsService.countsByStatus({})).rejects.toThrow('Boom');
  });
});

describe('claims by agent', () => {
  const row = (assignedTo: unknown) => ({ id: 'c1', type: 'incident', events: [], assignedTo });
  const answer = (...rows: unknown[]) =>
    fetchWithAuth.mockResolvedValue({ ok: true, json: async () => ({ success: true, data: rows, count: rows.length, page: 1, pageSize: 20, totalPages: 1 }) });
  const list = (assignedTo?: string) => claimsService.list({ page: 1, pageSize: 20, status: 'open', assignedTo });

  it('sends the agent next to the other filters', async () => {
    answer(row({ id: 'ana', name: 'Ana' }));
    expect((await list('ana')).data).toHaveLength(1);
    expect(fetchWithAuth.mock.calls[0][0]).toMatch(/status=open&assignedTo=ana$/);
  });

  it('fails instead of showing claims of others when the backend ignores the filter', async () => {
    answer(row({ id: 'ana', name: 'Ana' }), row(null));
    await expect(list('ana')).rejects.toThrow('Filtering by agent is not available yet.');
    await expect(list('unassigned')).rejects.toThrow('Filtering by agent is not available yet.');
    await expect(claimsService.countsByStatus({ assignedTo: 'luis' })).rejects.toThrow('Filtering by agent');
    expect((await list()).data).toHaveLength(2);
  });

  it('listAllAgents returns every agent, and fails on an unexpected answer', async () => {
    const agents = [{ id: 'ana', name: 'Ana', active: true }, { id: 'luis', name: 'Luis', active: false }];
    fetchWithAuth.mockResolvedValue({ ok: true, json: async () => ({ success: true, data: agents }) });
    expect(await claimsService.listAllAgents()).toEqual(agents);
    fetchWithAuth.mockResolvedValue({ ok: true, json: async () => ({ success: true }) });
    await expect(claimsService.listAllAgents()).rejects.toThrow('Unexpected agents response');
  });
});
