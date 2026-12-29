// @vitest-environment jsdom
import { useSyncExternalStore } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import ClaimsPage from './page';

// Minimal in-memory URL: router.replace/push change what useSearchParams returns, like in the app.
const url = vi.hoisted(() => {
  let params = new URLSearchParams();
  const listeners = new Set<() => void>();
  return {
    get: () => params,
    set: (href: string) => { params = new URLSearchParams(href.split('?')[1] ?? ''); listeners.forEach((l) => l()); },
    subscribe: (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; },
  };
});
const list = vi.hoisted(() => vi.fn());
const countsByStatus = vi.hoisted(() => vi.fn());
const user = vi.hoisted(() => ({ role: 'SUPER_ADMIN' }));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: url.set, replace: url.set }),
  usePathname: () => '/dashboard/claims',
  useSearchParams: () => useSyncExternalStore(url.subscribe, url.get),
}));
vi.mock('@/lib/auth', () => ({ authService: { getUser: () => user } }));
vi.mock('@/lib/airlines', () => ({ airlinesService: { getAll: () => Promise.resolve([{ id: 'al1', name: 'Test Air', code: 'TA' }]) } }));
vi.mock('@/lib/claims', () => ({ claimsService: { list, countsByStatus }, getClaimAirlines: () => Promise.resolve([]) }));

const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

describe('claims list search', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    url.set('/dashboard/claims');
    list.mockReset().mockResolvedValue({ data: [], count: 0, page: 1, pageSize: 20, totalPages: 0 });
    countsByStatus.mockReset().mockResolvedValue({});
  });
  afterEach(() => { cleanup(); vi.useRealTimers(); });

  it('typing continuously sends a single request, with the normalized ID', async () => {
    render(<ClaimsPage />);
    await wait(10);
    expect(list).toHaveBeenCalledTimes(1); // initial load
    list.mockClear();

    const input = screen.getByPlaceholderText(/search by claim number/i);
    const text = ' arts-2026-000001';
    for (let i = 1; i <= text.length; i++) {
      fireEvent.change(input, { target: { value: text.slice(0, i) } });
      await wait(50); // faster than the 300 ms debounce
    }
    expect(list).not.toHaveBeenCalled();

    await wait(300);
    expect(list).toHaveBeenCalledTimes(1);
    expect(list.mock.calls[0][0]).toMatchObject({ q: 'ARTS-2026-000001', page: 1 });
  });
});

describe('claim counters', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    user.role = 'SUPER_ADMIN';
    url.set('/dashboard/claims');
    list.mockReset().mockResolvedValue({ data: [], count: 0, page: 1, pageSize: 20, totalPages: 0 });
    countsByStatus.mockReset().mockResolvedValue({ open: 3 });
  });
  afterEach(() => { cleanup(); vi.useRealTimers(); });

  it('follow the airline and date filters, but not the status or the page', async () => {
    render(<ClaimsPage />);
    await wait(10);
    expect(screen.getByRole('list', { name: 'Claims by status' }).textContent).toContain('Open3');
    expect(countsByStatus).toHaveBeenCalledTimes(1);

    await act(async () => url.set('/dashboard/claims?status=closed&page=2'));
    await wait(10);
    expect(countsByStatus).toHaveBeenCalledTimes(1);

    await act(async () => url.set('/dashboard/claims?airline=TA&from=2026-12-01&to=2026-12-31'));
    await wait(10);
    expect(countsByStatus).toHaveBeenCalledTimes(2);
    expect(countsByStatus.mock.calls[1][0]).toEqual({ airlineId: 'al1', dateFrom: '2026-12-01', dateTo: '2026-12-31' });
  });

  it.each(['ADMIN', 'VIEWER'])('%s (airline) neither sees nor requests them', async (role) => {
    user.role = role;
    render(<ClaimsPage />);
    await wait(10);
    expect(list).toHaveBeenCalled();
    expect(screen.queryByRole('list', { name: 'Claims by status' })).toBeNull();
    expect(countsByStatus).not.toHaveBeenCalled();
  });

  it('an error in the counters does not block the list', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    countsByStatus.mockRejectedValue(new Error('500'));
    render(<ClaimsPage />);
    await wait(10);
    expect(screen.getByRole('alert').textContent).toContain('claim counts');
    expect(screen.getByText('No claims found')).toBeTruthy();
  });
});
