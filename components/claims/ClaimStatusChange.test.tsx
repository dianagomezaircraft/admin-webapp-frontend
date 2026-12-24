// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ClaimStatusChange } from './ClaimStatusChange';
import { StatusConflictError } from '@/lib/claims';

vi.mock('@/lib/supabase', () => ({ supabase: {} }));

afterEach(cleanup);

const setup = (props: Partial<Parameters<typeof ClaimStatusChange>[0]> = {}) => {
  const submit = props.submit ?? vi.fn().mockResolvedValue(undefined);
  const onConflict = props.onConflict ?? vi.fn();
  const utils = render(<ClaimStatusChange claimNumber="ARTS-000001" currentStatus="inReview" submit={submit} onConflict={onConflict} {...props} />);
  return { submit, onConflict, ...utils };
};
const choose = (status: string) => fireEvent.change(screen.getByLabelText('Status'), { target: { value: status } });
const noteBox = () => screen.getByLabelText(/Internal note/) as HTMLTextAreaElement;
const confirm = () => fireEvent.click(screen.getByRole('button', { name: 'Confirm change' }));

describe('ClaimStatusChange', () => {
  it('offers only the transitions the backend allows', () => {
    setup();
    const options = [...(screen.getByLabelText('Status') as HTMLSelectElement).options].map((o) => o.value);
    expect(options).toEqual(['inReview', 'awaitingYou', 'settled', 'closed']);
  });

  it('a closed claim cannot change status', () => {
    setup({ currentStatus: 'closed' });
    expect((screen.getByLabelText('Status') as HTMLSelectElement).disabled).toBe(true);
  });

  it('note is marked ARTS-only, with a 2000 counter', () => {
    setup();
    choose('settled');
    expect(screen.getByText(/Only visible to ARTS/)).toBeTruthy();
    fireEvent.change(noteBox(), { target: { value: 'abc' } });
    expect(screen.getByText('3 / 2000')).toBeTruthy();
  });

  it('a note over the limit is never cut silently: text kept, counter flagged', () => {
    setup();
    choose('settled');
    expect(noteBox().maxLength).toBe(-1); // no maxLength: the browser would truncate a paste without telling the user
    fireEvent.change(noteBox(), { target: { value: 'x'.repeat(2001) } });
    expect(noteBox().value).toHaveLength(2001);
    expect(screen.getByText('2001 / 2000').className).toContain('text-red');
  });

  it('a pasted note over 2000 characters is not sent', async () => {
    const { submit } = setup();
    choose('settled');
    fireEvent.change(noteBox(), { target: { value: 'x'.repeat(2001) } });
    confirm();
    expect((await screen.findByRole('alert')).textContent).toContain('2000 characters or fewer');
    expect(submit).not.toHaveBeenCalled();
  });

  it('sends status, expectedStatus and the note in one submit', async () => {
    const { submit } = setup();
    choose('settled');
    fireEvent.change(noteBox(), { target: { value: '  Paid by insurer  ' } });
    confirm();
    await waitFor(() => expect(submit).toHaveBeenCalledExactlyOnceWith({ status: 'settled', expectedStatus: 'inReview', note: 'Paid by insurer' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('when the change fails, the modal stays open and keeps the typed note', async () => {
    const { submit } = setup({ submit: vi.fn().mockRejectedValue(new Error('500')) });
    choose('settled');
    fireEvent.change(noteBox(), { target: { value: 'Context for the team' } });
    confirm();
    expect((await screen.findByRole('alert')).textContent).toContain("We couldn't update the status. Please try again.");
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(noteBox().value).toBe('Context for the team');
    expect(submit).toHaveBeenCalledTimes(1);
  });

  it('409: tells who wins, reports the real status, keeps the note, and a retry uses the new expectedStatus', async () => {
    const submit = vi.fn().mockRejectedValueOnce(new StatusConflictError('awaitingYou')).mockResolvedValueOnce(undefined);
    const { onConflict, rerender } = setup({ submit });
    choose('settled');
    fireEvent.change(noteBox(), { target: { value: 'Keep me' } });
    confirm();
    expect((await screen.findByRole('alert')).textContent).toContain('Another user already changed the status to Awaiting you');
    expect(onConflict).toHaveBeenCalledWith('awaitingYou');
    expect(noteBox().value).toBe('Keep me');

    rerender(<ClaimStatusChange claimNumber="ARTS-000001" currentStatus="awaitingYou" submit={submit} onConflict={onConflict} />);
    confirm();
    await waitFor(() => expect(submit).toHaveBeenLastCalledWith({ status: 'settled', expectedStatus: 'awaitingYou', note: 'Keep me' }));
  });

  it('409 with an unknown body shape: conflict message (not the generic one), page asked to reload, note kept', async () => {
    const onConflict = vi.fn().mockResolvedValue(undefined);
    setup({ submit: vi.fn().mockRejectedValue(new StatusConflictError(null)), onConflict });
    choose('settled');
    fireEvent.change(noteBox(), { target: { value: 'Keep me' } });
    confirm();
    expect((await screen.findByRole('alert')).textContent).toContain('Another user already changed the status');
    expect(onConflict).toHaveBeenCalledWith(null);
    expect(noteBox().value).toBe('Keep me');
  });

  it('double click on Confirm sends one request', async () => {
    let resolve!: () => void;
    const submit = vi.fn(() => new Promise<void>((r) => (resolve = r)));
    setup({ submit });
    choose('closed');
    const button = screen.getByRole('button', { name: 'Confirm change' });
    fireEvent.click(button);
    fireEvent.click(button);
    resolve();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(submit).toHaveBeenCalledTimes(1);
  });
});
