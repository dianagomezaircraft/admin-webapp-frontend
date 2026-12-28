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

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: url.set, replace: url.set }),
  usePathname: () => '/dashboard/claims',
  useSearchParams: () => useSyncExternalStore(url.subscribe, url.get),
}));
vi.mock('@/lib/auth', () => ({ authService: { getUser: () => ({ role: 'SUPER_ADMIN' }) } }));
vi.mock('@/lib/airlines', () => ({ airlinesService: { getAll: () => Promise.resolve([]) } }));
vi.mock('@/lib/claims', () => ({ claimsService: { list }, getClaimAirlines: () => Promise.resolve([]) }));

const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

describe('claims list search', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    url.set('/dashboard/claims');
    list.mockReset().mockResolvedValue({ data: [], count: 0, page: 1, pageSize: 20, totalPages: 0 });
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
