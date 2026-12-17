import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchWithAuth } from './auth';

describe('fetchWithAuth without a usable session', () => {
  let location: { pathname: string; search: string; href: string };

  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
      removeItem: (k: string) => store.delete(k),
    });
    vi.stubGlobal('document', { cookie: '' });
    location = { pathname: '/dashboard/claims/abc', search: '?x=1', href: '' };
    vi.stubGlobal('window', { location });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ status: 401 }));
  });

  afterEach(() => vi.unstubAllGlobals());

  it('redirects to login with the current page as returnUrl', async () => {
    await expect(fetchWithAuth('/x')).rejects.toThrow();
    expect(location.href).toBe('/auth/login?returnUrl=%2Fdashboard%2Fclaims%2Fabc%3Fx%3D1');
  });
});
