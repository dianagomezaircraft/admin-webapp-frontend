// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const listAgents = vi.fn();
const assignAgent = vi.fn();

vi.mock('@/lib/auth', () => ({ fetchWithAuth: vi.fn() }));
vi.mock('@/lib/supabase', () => ({ supabase: {} }));
vi.mock('@/lib/claims', async () => {
  const actual = await vi.importActual<typeof import('@/lib/claims')>('@/lib/claims');
  return { ...actual, claimsService: { listAgents, assignAgent } };
});

const { AssignError } = await import('@/lib/claims');
const { ClaimAssignee } = await import('./ClaimAssignee');

// Fictitious agents: the real list is pending ARTS (G3).
const CARLOS = { id: 'a1', name: 'Carlos Mendoza', active: true };
const LAURA = { id: 'a2', name: 'Laura Test', active: true };

const onAssigned = vi.fn();
const reload = vi.fn();
const setup = async (agent: { id: string; name: string } | null = null) => {
  render(<ClaimAssignee claimId="uuid-1" agent={agent} onAssigned={onAssigned} reload={reload} />);
  await screen.findByRole('option', { name: LAURA.name });
};
const select = () => screen.getByLabelText('Assign agent') as HTMLSelectElement;
const choose = (id: string) => fireEvent.change(select(), { target: { value: id } });
const button = () => screen.getByRole('button', { name: /Confirm|Saving/ }) as HTMLButtonElement;

beforeEach(() => {
  listAgents.mockReset().mockResolvedValue([CARLOS, LAURA]);
  assignAgent.mockReset().mockResolvedValue(CARLOS);
  onAssigned.mockReset();
  reload.mockReset().mockResolvedValue(undefined);
});
afterEach(cleanup);

describe('ClaimAssignee', () => {
  it('assigns the chosen agent only after confirming', async () => {
    await setup();
    expect(screen.getByText('Unassigned')).toBeTruthy();
    choose(CARLOS.id);
    expect(assignAgent).not.toHaveBeenCalled();
    fireEvent.click(button());
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect(assignAgent).toHaveBeenCalledWith('uuid-1', { agentId: 'a1', expectedAgentId: null });
    expect(onAssigned).toHaveBeenCalledWith(CARLOS);
  });

  it('shows the current agent and sends it as expectedAgentId when reassigning', async () => {
    await setup(CARLOS);
    expect(screen.getByText(CARLOS.name)).toBeTruthy();
    expect(screen.queryByRole('option', { name: CARLOS.name })).toBeNull();
    choose(LAURA.id);
    fireEvent.click(button());
    await waitFor(() => expect(assignAgent).toHaveBeenCalledWith('uuid-1', { agentId: 'a2', expectedAgentId: 'a1' }));
  });

  it('double click on confirm sends a single request and disables the button', async () => {
    await setup();
    assignAgent.mockReturnValue(new Promise(() => {}));
    choose(CARLOS.id);
    const btn = button();
    fireEvent.click(btn);
    fireEvent.click(btn);
    expect(assignAgent).toHaveBeenCalledTimes(1);
    expect(button().disabled).toBe(true);
    expect(button().textContent).toContain('Saving');
    expect(select().disabled).toBe(true);
  });

  it('a network error warns, keeps the selection and lets the user retry', async () => {
    await setup();
    assignAgent.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    choose(CARLOS.id);
    fireEvent.click(button());
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain("couldn't assign");
    expect(alert.textContent).not.toContain('Failed to fetch');
    expect(select().value).toBe(CARLOS.id);
    fireEvent.click(button());
    await waitFor(() => expect(assignAgent).toHaveBeenCalledTimes(2));
    expect(assignAgent.mock.calls[1]).toEqual(assignAgent.mock.calls[0]); // same body on retry
  });

  it('no permission: clear message', async () => {
    await setup();
    assignAgent.mockRejectedValue(new AssignError('forbidden'));
    choose(CARLOS.id);
    fireEvent.click(button());
    expect((await screen.findByRole('alert')).textContent).toContain("don't have permission");
  });

  it('agent no longer active: says so and drops them from the list', async () => {
    await setup();
    assignAgent.mockRejectedValue(new AssignError('inactive'));
    listAgents.mockResolvedValue([LAURA]);
    choose(CARLOS.id);
    fireEvent.click(button());
    expect((await screen.findByRole('alert')).textContent).toContain('no longer active');
    await waitFor(() => expect(screen.queryByRole('option', { name: CARLOS.name })).toBeNull());
    expect(select().value).toBe('');
  });

  it('agent not found: says so and drops them from the list', async () => {
    await setup();
    assignAgent.mockRejectedValue(new AssignError('notFound'));
    listAgents.mockResolvedValue([LAURA]);
    choose(CARLOS.id);
    fireEvent.click(button());
    expect((await screen.findByRole('alert')).textContent).toContain('no longer exists');
    await waitFor(() => expect(screen.queryByRole('option', { name: CARLOS.name })).toBeNull());
    expect(select().value).toBe('');
  });

  it('someone else assigned first: shows the real agent', async () => {
    await setup();
    assignAgent.mockRejectedValue(new AssignError('conflict', LAURA));
    choose(CARLOS.id);
    fireEvent.click(button());
    expect((await screen.findByRole('alert')).textContent).toContain('Another user');
    expect(onAssigned).toHaveBeenCalledWith(LAURA);
    expect(reload).toHaveBeenCalled();
  });

  it('saved but the reload fails: keeps the new agent and says so', async () => {
    await setup();
    reload.mockRejectedValue(new Error('network'));
    choose(CARLOS.id);
    fireEvent.click(button());
    expect((await screen.findByRole('alert')).textContent).toContain("couldn't refresh");
    expect(onAssigned).toHaveBeenCalledWith(CARLOS);
  });

  it('the list fails to load: warning with retry', async () => {
    listAgents.mockRejectedValueOnce(new Error('network'));
    render(<ClaimAssignee claimId="uuid-1" agent={null} onAssigned={onAssigned} reload={reload} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('option', { name: CARLOS.name })).toBeTruthy();
  });
});
