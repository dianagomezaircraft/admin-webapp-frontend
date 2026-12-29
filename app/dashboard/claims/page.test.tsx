// @vitest-environment jsdom
import { useSyncExternalStore } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { AgentFilterError } from '@/lib/claims.logic';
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
const listAllAgents = vi.hoisted(() => vi.fn(() => Promise.resolve([] as object[])));
const user = vi.hoisted(() => ({ role: 'SUPER_ADMIN' }));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: url.set, replace: url.set }),
  usePathname: () => '/dashboard/claims',
  useSearchParams: () => useSyncExternalStore(url.subscribe, url.get),
}));
vi.mock('@/lib/auth', () => ({ authService: { getUser: () => user } }));
vi.mock('@/lib/airlines', () => ({ airlinesService: { getAll: () => Promise.resolve([{ id: 'al1', name: 'Test Air', code: 'TA' }]) } }));
vi.mock('@/lib/claims', () => ({ claimsService: { list, countsByStatus, listAllAgents }, getClaimAirlines: () => Promise.resolve([]) }));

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

describe('claims by agent', () => {
  const ANA = { id: 'ana', name: 'Ana Agent', active: true };
  const row = (n: number, assignedTo: unknown) => ({
    id: `c${n}`, number: `IN-2026-00${n}`, type: 'incident', status: 'open', airline: null, lossDate: null, form: {}, createdAt: '2026-12-01', assignedTo,
  });
  const rows = (...data: unknown[]) => ({ data, count: data.length, page: 1, pageSize: 20, totalPages: data.length ? 1 : 0 });
  const filter = () => screen.getByLabelText('Assigned agent') as HTMLSelectElement;

  beforeEach(() => {
    vi.useFakeTimers();
    user.role = 'SUPER_ADMIN';
    url.set('/dashboard/claims');
    list.mockReset().mockResolvedValue(rows(row(1, ANA), row(2, null), row(3, undefined)));
    countsByStatus.mockReset().mockResolvedValue({});
    listAllAgents.mockReset().mockResolvedValue([ANA, { id: 'luis', name: 'Luis Agent', active: false }]);
  });
  afterEach(() => { cleanup(); vi.useRealTimers(); });

  it('shows who each claim is assigned to', async () => {
    render(<ClaimsPage />);
    await wait(10);
    expect(screen.getByRole('columnheader', { name: 'Assigned to' })).toBeTruthy();
    const cells = screen.getAllByRole('row').slice(1).map((r) => r.children[6].textContent);
    expect(cells).toEqual(['Ana Agent', 'Unassigned', '—']);
    expect([...filter().options].map((o) => o.text)).toEqual(['All Agents', 'Unassigned', 'Ana Agent', 'Luis Agent (inactive)']);
  });

  it('with results: keeps the status, goes back to page 1 and the counters follow', async () => {
    url.set('/dashboard/claims?status=open&page=1');
    render(<ClaimsPage />);
    await wait(10);
    list.mockResolvedValue(rows(row(1, ANA)));
    fireEvent.change(filter(), { target: { value: 'ana' } });
    await wait(10);
    expect(url.get().toString()).toBe('status=open&agent=ana');
    expect(list.mock.lastCall?.[0]).toMatchObject({ status: 'open', assignedTo: 'ana', page: 1 });
    expect(countsByStatus.mock.lastCall?.[0]).toEqual({ assignedTo: 'ana' });
    expect(screen.getAllByRole('row')).toHaveLength(2);
  });

  it('without results: says so and lets the user clear the filter', async () => {
    list.mockResolvedValue(rows());
    url.set('/dashboard/claims?agent=unassigned');
    render(<ClaimsPage />);
    await wait(10);
    expect(filter().value).toBe('unassigned'); // kept from the address
    expect(screen.getByText('No claims found matching your filters')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    await wait(10);
    expect(url.get().toString()).toBe('');
  });

  it('a backend without the filter gives a single notice, never a wrong list or wrong totals', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    list.mockRejectedValue(new AgentFilterError());
    countsByStatus.mockRejectedValue(new AgentFilterError());
    url.set('/dashboard/claims?agent=ana');
    render(<ClaimsPage />);
    await wait(10);
    expect(screen.getByText('Filtering by agent is not available yet.')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('if the agents fail to load, the list works and the filter in use stays visible', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    listAllAgents.mockRejectedValue(new Error('500'));
    list.mockResolvedValue(rows(row(1, ANA)));
    url.set('/dashboard/claims?agent=ana');
    render(<ClaimsPage />);
    await wait(10);
    expect(filter().selectedOptions[0].text).toBe('Selected agent');
    expect(screen.getAllByRole('row')).toHaveLength(2);
  });

  it.each(['ADMIN', 'VIEWER'])('%s (airline) has no column or filter, and the address cannot force it', async (role) => {
    user.role = role;
    url.set('/dashboard/claims?agent=ana');
    render(<ClaimsPage />);
    await wait(10);
    expect(screen.queryByLabelText('Assigned agent')).toBeNull();
    expect(screen.queryByRole('columnheader', { name: 'Assigned to' })).toBeNull();
    expect(listAllAgents).not.toHaveBeenCalled();
    expect(list.mock.lastCall?.[0].assignedTo).toBeUndefined();
  });
});
