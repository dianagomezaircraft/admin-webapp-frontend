// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const updateStatus = vi.fn();
const getById = vi.fn();
const getMessages = vi.fn();
const listAgents = vi.fn();
const session = vi.hoisted(() => ({ role: 'SUPER_ADMIN', airlineId: 'al1' }));

vi.mock('next/navigation', () => ({ useParams: () => ({ id: 'ARTS-2026-000001' }), notFound: () => { throw new Error('notFound'); } }));
vi.mock('@/lib/auth', () => ({ authService: { getUser: () => session }, fetchWithAuth: vi.fn() }));
vi.mock('@/lib/supabase', () => ({ supabase: {} }));
vi.mock('@/lib/claims', async () => {
  const actual = await vi.importActual<typeof import('@/lib/claims')>('@/lib/claims');
  return { ...actual, claimsService: { getById, getMessages, updateStatus, listAgents, assignAgent: vi.fn(), getAttachmentUrl: vi.fn(), listMessages: () => Promise.resolve([]) } };
});

const { StatusConflictError } = await import('@/lib/claims');
const { default: ClaimDetailPage } = await import('./page');

const claim = (status: string) => ({
  id: 'uuid-1', number: 'ARTS-2026-000001', type: 'incident', status, lossDate: null, registration: null, location: null,
  reporterName: 'Ana', reporterEmail: 'a@a.test', form: {}, attachments: [], events: [], airline: null,
  createdAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-01T10:00:00Z',
});

const open = async (status = 'open') => {
  getById.mockResolvedValue(claim(status));
  render(<ClaimDetailPage />);
  return screen.findByRole('heading', { name: 'ARTS-2026-000001' });
};
const choose = (value: string) => fireEvent.change(screen.getByLabelText('Status'), { target: { value } });
const noteBox = () => screen.getByLabelText(/Internal note/) as HTMLTextAreaElement;
const confirmBtn = () => screen.getByRole('button', { name: /Confirm change|Updating/ });

beforeEach(() => { session.role = 'SUPER_ADMIN'; listAgents.mockReset().mockResolvedValue([]); updateStatus.mockReset(); getById.mockReset(); getMessages.mockReset().mockResolvedValue([]); });
afterEach(cleanup);

describe('claim conversation', () => {
  it('ARTS sees it, requested with the claim UUID', async () => {
    await open();
    expect(await screen.findByText('No messages yet')).toBeTruthy();
    expect(getMessages).toHaveBeenCalledExactlyOnceWith('uuid-1');
  });

  it.each(['ADMIN', 'VIEWER'])('%s (airline) does not see it and the messages are not requested', async (r) => {
    session.role = r;
    await open();
    expect(screen.queryByText('Conversation')).toBeNull();
    expect(getMessages).not.toHaveBeenCalled();
  });

  it('a messages error does not block the claim', async () => {
    getMessages.mockRejectedValue(new Error('500'));
    await open();
    expect(await screen.findByText(/couldn't load the conversation/)).toBeTruthy();
    expect(screen.getByLabelText('Status')).toBeTruthy();
    expect(screen.getByText('History')).toBeTruthy();
  });
});

describe('claim status change', () => {
  it('only the allowed transitions are offered', async () => {
    await open('open');
    const values = [...(screen.getByLabelText('Status') as HTMLSelectElement).options].map((o) => o.value);
    expect(values).toEqual(['open', 'inReview']);
  });

  it('a closed claim has no status selector', async () => {
    await open('closed');
    expect(screen.queryByLabelText('Status')).toBeNull();
  });

  it('choosing a status opens the modal and sends nothing until confirmed; confirm sends once and refreshes', async () => {
    await open();
    updateStatus.mockResolvedValue('inReview');
    choose('inReview');
    expect(screen.getByRole('dialog').textContent).toContain('Open');
    expect(screen.getByRole('dialog').textContent).toContain('In review');
    expect(updateStatus).not.toHaveBeenCalled();
    getById.mockResolvedValue(claim('inReview'));
    fireEvent.click(confirmBtn());
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(updateStatus).toHaveBeenCalledTimes(1);
    expect(updateStatus).toHaveBeenCalledWith('uuid-1', { status: 'inReview', expectedStatus: 'open', note: null });
    expect(getById).toHaveBeenCalledTimes(2);
    expect((screen.getByLabelText('Status') as HTMLSelectElement).value).toBe('inReview');
  });

  it('cancel (button or Escape) sends nothing and keeps the status', async () => {
    await open();
    choose('inReview');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    choose('inReview');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(updateStatus).not.toHaveBeenCalled();
    expect((screen.getByLabelText('Status') as HTMLSelectElement).value).toBe('open');
  });

  it('double click on confirm sends a single request and disables the button meanwhile', async () => {
    await open();
    let resolve!: (v: string) => void;
    updateStatus.mockReturnValue(new Promise<string>((r) => { resolve = r; }));
    choose('inReview');
    const btn = confirmBtn();
    fireEvent.click(btn);
    fireEvent.click(btn);
    expect(updateStatus).toHaveBeenCalledTimes(1);
    expect((confirmBtn() as HTMLButtonElement).disabled).toBe(true);
    getById.mockResolvedValue(claim('inReview'));
    resolve('inReview');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('an API error keeps the modal open with the message and does not change the status', async () => {
    await open();
    updateStatus.mockRejectedValue(new Error('network'));
    choose('inReview');
    fireEvent.click(confirmBtn());
    expect((await screen.findByRole('alert')).textContent).toContain("couldn't update");
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(getById).toHaveBeenCalledTimes(1);
  });

  it('a 409 tells the user, closes the modal and shows the real status', async () => {
    await open();
    updateStatus.mockRejectedValue(new StatusConflictError('Conflict', 'settled'));
    choose('inReview');
    getById.mockResolvedValue(claim('settled'));
    fireEvent.click(confirmBtn());
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByRole('alert').textContent).toContain('Settled');
    expect(getById).toHaveBeenCalledTimes(2);
    expect((screen.getByLabelText('Status') as HTMLSelectElement).value).toBe('settled');
  });

  it('a 409 without currentStatus still reloads the claim', async () => {
    await open();
    updateStatus.mockRejectedValue(new StatusConflictError('Conflict', null));
    choose('inReview');
    getById.mockResolvedValue(claim('awaitingYou'));
    fireEvent.click(confirmBtn());
    await waitFor(() => expect((screen.getByLabelText('Status') as HTMLSelectElement).value).toBe('awaitingYou'));
    expect(getById).toHaveBeenCalledTimes(2);
  });

  it('a 409 whose reload fails still applies the real status and does not claim a change was saved', async () => {
    await open();
    updateStatus.mockRejectedValue(new StatusConflictError('Conflict', 'inReview'));
    choose('inReview');
    getById.mockRejectedValue(new Error('network'));
    fireEvent.click(confirmBtn());
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect((screen.getByLabelText('Status') as HTMLSelectElement).value).toBe('inReview');
    const alerts = screen.getAllByRole('alert').map((a) => a.textContent).join(' ');
    expect(alerts).toContain('In review');
    expect(alerts).not.toContain('The status was changed');
  });

  it('the note goes with the status in one request; the modal says only ARTS sees it', async () => {
    await open();
    updateStatus.mockResolvedValue('inReview');
    choose('inReview');
    expect(screen.getByText(/Only visible to ARTS/)).toBeTruthy();
    fireEvent.change(noteBox(), { target: { value: '  check engine logs  ' } });
    fireEvent.click(confirmBtn());
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(updateStatus).toHaveBeenCalledExactlyOnceWith('uuid-1', { status: 'inReview', expectedStatus: 'open', note: 'check engine logs' });
  });

  it('a note over the limit is never cut silently: text kept, counter flagged, nothing sent', async () => {
    await open();
    choose('inReview');
    expect(noteBox().maxLength).toBe(-1);
    fireEvent.change(noteBox(), { target: { value: 'x'.repeat(2001) } });
    expect(noteBox().value).toHaveLength(2001);
    expect(screen.getByText('2001 / 2000').className).toContain('text-red');
    fireEvent.click(confirmBtn());
    expect((await screen.findByRole('alert')).textContent).toContain('2000 characters or fewer');
    expect(updateStatus).not.toHaveBeenCalled();
  });

  it('an API error keeps the typed note', async () => {
    await open();
    updateStatus.mockRejectedValue(new Error('network'));
    choose('inReview');
    fireEvent.change(noteBox(), { target: { value: 'Keep me' } });
    fireEvent.click(confirmBtn());
    await screen.findByRole('alert');
    expect(noteBox().value).toBe('Keep me');
  });
});

describe('claim agent assignment by role', () => {
  const assigned = {
    ...claim('open'),
    airline: { id: 'al1', name: 'Test Air', code: 'TA' },
    assignedTo: { id: 'a1', name: 'Carlos Mendoza' },
    events: [{ id: 'e1', status: null, title: 'Agent assigned', note: null, internal: false, createdAt: '2026-12-02T10:00:00Z',
      actor: { firstName: 'Ana', lastName: 'Arts' }, assignedAgent: { id: 'a1', name: 'Carlos Mendoza' } }],
  };
  const show = async (role: string) => {
    session.role = role;
    getById.mockResolvedValue(assigned);
    render(<ClaimDetailPage />);
    await screen.findByRole('heading', { name: 'ARTS-2026-000001' });
  };

  it('ARTS sees the selector, the assigned agent and who assigned it in the history', async () => {
    await show('SUPER_ADMIN');
    expect(screen.getByLabelText('Assign agent')).toBeTruthy();
    expect(screen.getByText('Assigned to Carlos Mendoza')).toBeTruthy();
    expect(screen.getByText('By Ana Arts')).toBeTruthy();
  });

  it('an airline user gets no selector, no agent and no agents request', async () => {
    await show('ADMIN');
    expect(screen.queryByLabelText('Assign agent')).toBeNull();
    expect(screen.queryByText(/Carlos Mendoza/)).toBeNull();
    expect(listAgents).not.toHaveBeenCalled();
  });
});
