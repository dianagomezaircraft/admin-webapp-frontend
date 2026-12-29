// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ClaimCounters } from './ClaimCounters';

const cards = () => screen.getAllByRole('listitem').map((li) => li.textContent);

beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => {}); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('ClaimCounters', () => {
  it('with data: one card per status, in order', async () => {
    const load = vi.fn().mockResolvedValue({ open: 3, inReview: 1, awaitingYou: 0, settled: 2, closed: 12 });
    render(<ClaimCounters params={{}} load={load} />);
    expect(cards()).toEqual(['Open–', 'In review–', 'Awaiting you–', 'Settled–', 'Closed–']); // loading: no number yet
    await waitFor(() => expect(cards()).toEqual(['Open3', 'In review1', 'Awaiting you0', 'Settled2', 'Closed12']));
  });

  it('without data: every card shows 0', async () => {
    render(<ClaimCounters params={{}} load={vi.fn().mockResolvedValue({})} />);
    await waitFor(() => expect(cards()).toEqual(['Open0', 'In review0', 'Awaiting you0', 'Settled0', 'Closed0']));
  });

  it('error, then "Try again" shows the totals', async () => {
    const load = vi.fn().mockRejectedValueOnce(new Error('500')).mockResolvedValueOnce({ open: 4 });
    render(<ClaimCounters params={{}} load={load} />);
    expect((await screen.findByRole('alert')).textContent).toContain("couldn't load the claim counts");
    expect(screen.queryByRole('listitem')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(cards()[0]).toBe('Open4'));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('a filter change asks again; equal filters do not', async () => {
    const load = vi.fn().mockResolvedValueOnce({ open: 5 }).mockResolvedValueOnce({ open: 2 });
    const { rerender } = render(<ClaimCounters params={{ airlineId: 'a' }} load={load} />);
    await waitFor(() => expect(cards()[0]).toBe('Open5'));
    rerender(<ClaimCounters params={{ airlineId: 'a' }} load={load} />);
    expect(load).toHaveBeenCalledTimes(1);
    rerender(<ClaimCounters params={{ airlineId: 'b' }} load={load} />);
    expect(cards()[0]).toBe('Open–'); // never the totals of the previous filter
    await waitFor(() => expect(cards()[0]).toBe('Open2'));
    expect(load.mock.calls[1][0]).toEqual({ airlineId: 'b' });
  });

  it('a slow answer for old filters does not replace the current one', async () => {
    let answerOld: (counts: Record<string, number>) => void = () => {};
    const load = vi.fn()
      .mockReturnValueOnce(new Promise((r) => { answerOld = r; }))
      .mockResolvedValueOnce({ open: 2 });
    const { rerender } = render(<ClaimCounters params={{ airlineId: 'a' }} load={load} />);
    rerender(<ClaimCounters params={{ airlineId: 'b' }} load={load} />);
    await waitFor(() => expect(cards()[0]).toBe('Open2'));
    answerOld({ open: 99 });
    await Promise.resolve();
    expect(cards()[0]).toBe('Open2');
  });
});
