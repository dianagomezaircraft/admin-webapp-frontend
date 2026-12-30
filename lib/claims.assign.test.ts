// Contract confirmed (backend Swagger): GET /claims/agents?active=true and PATCH /claims/:id/agent.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const fetchWithAuth = vi.fn();
vi.mock('./auth', () => ({ fetchWithAuth }));
vi.mock('./supabase', () => ({ supabase: {} }));

const { claimsService, AssignError } = await import('./claims');

const res = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
beforeEach(() => fetchWithAuth.mockReset());

describe('listAgents', () => {
  it('only returns agents explicitly marked active (inactive or unmarked are left out)', async () => {
    fetchWithAuth.mockResolvedValue(res(200, { data: [
      { id: 'a1', name: 'Carlos Mendoza', active: true },
      { id: 'a2', name: 'Inactive', active: false },
      { id: 'a3', name: 'No flag' },
    ] }));
    expect((await claimsService.listAgents()).map((a) => a.id)).toEqual(['a1']);
    expect(fetchWithAuth.mock.calls[0][0]).toContain('/claims/agents?active=true');
  });
});

describe('agents without a name (nullable in the Swagger)', () => {
  it('are labelled with their email', async () => {
    fetchWithAuth.mockResolvedValue(res(200, { data: [{ id: 'a1', name: null, email: 'agent@arts.test', active: true }] }));
    expect((await claimsService.listAgents())[0].name).toBe('agent@arts.test');
  });
});

describe('assignAgent', () => {
  const body = { agentId: 'a1', expectedAgentId: null };

  it('sends the PATCH and returns the assigned agent', async () => {
    fetchWithAuth.mockResolvedValue(res(200, { data: { assignedTo: { id: 'a1', name: 'Carlos Mendoza' } } }));
    expect(await claimsService.assignAgent('uuid-1', body)).toEqual({ id: 'a1', name: 'Carlos Mendoza' });
    const [url, options] = fetchWithAuth.mock.calls[0];
    expect(url).toContain('/claims/uuid-1/agent');
    expect(options).toEqual({ method: 'PATCH', body: JSON.stringify(body) });
  });

  it('a 409 whose currentAgent is the requested one is a success (retry after a lost response)', async () => {
    fetchWithAuth.mockResolvedValue(res(409, { currentAgent: { id: 'a1', name: 'Carlos Mendoza' } }));
    expect(await claimsService.assignAgent('uuid-1', body)).toEqual({ id: 'a1', name: 'Carlos Mendoza' });
  });

  it.each([
    [403, {}, 'forbidden'],
    [404, {}, 'unknown'], // claim not found
    [422, { code: 'AGENT_INACTIVE' }, 'inactive'],
    [422, { code: 'AGENT_NOT_FOUND' }, 'notFound'],
    [422, {}, 'unknown'],
    [409, { currentAgent: { id: 'a2', name: 'Laura Test' } }, 'conflict'],
    [500, { message: 'stack trace' }, 'unknown'],
  ])('%i %o -> %s', async (status, payload, code) => {
    fetchWithAuth.mockResolvedValue(res(status, payload));
    const err = await claimsService.assignAgent('uuid-1', body).catch((e) => e);
    expect(err).toBeInstanceOf(AssignError);
    expect(err.code).toBe(code);
    if (code === 'conflict') expect(err.currentAgent).toEqual({ id: 'a2', name: 'Laura Test' });
  });
});
