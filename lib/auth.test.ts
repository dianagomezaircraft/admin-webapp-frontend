import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { authService, fetchWithAuth } from './auth';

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

describe('mock API mode (NEXT_PUBLIC_USE_MOCK_API=true)', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
      removeItem: (k: string) => store.delete(k),
    });
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('real network must not be used')));
    vi.stubEnv('NEXT_PUBLIC_USE_MOCK_API', 'true');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('logs in and reads claims from the dummy backend, never the real network', async () => {
    const auth = await authService.login({ email: 'qa@arts.test', password: 'x' });
    expect(auth.data.user.role).toBe('SUPER_ADMIN');
    const r = await fetchWithAuth('http://localhost:3001/api/claims/ARTS-000001');
    expect(r.status).toBe(200);
    expect((await r.json()).data.number).toBe('ARTS-000001');
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('authService.login errors', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('shows the backend "error" field when login fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, json: async () => ({ success: false, error: 'Invalid credentials' }) }));
    await expect(authService.login({ email: 'a@b.co', password: 'x' })).rejects.toThrow('Invalid credentials');
  });
});
