import { describe, expect, it } from 'vitest';
import { DEFAULT_AFTER_LOGIN, loginUrlFor, safeReturnUrl } from './returnUrl';

const origin = 'https://portal.test';

describe('safeReturnUrl', () => {
  it('falls back to /dashboard', () => expect(DEFAULT_AFTER_LOGIN).toBe('/dashboard'));

  // Acceptance cases from the user story's test list.
  it('accepts /claims/ARTS-000001', () => expect(safeReturnUrl('/claims/ARTS-000001', origin)).toBe('/claims/ARTS-000001'));
  it.each(['https://otro-sitio.com', '//otro-sitio.com'])('rejects %s', (v) =>
    expect(safeReturnUrl(v, origin)).toBe(DEFAULT_AFTER_LOGIN));

  it.each(['/dashboard/claims/1', '/dashboard/claims/ARTS-000001?tab=x'])('keeps internal path %s', (v) =>
    expect(safeReturnUrl(v, origin)).toBe(v));

  it.each([null, undefined, '', 'dashboard', '//evil.com', '/\\evil.com', '/\\/evil.com', 'https://evil.com/x',
    'javascript:alert(1)', '/%0d%0aevil', ' /dashboard', 'https://portal.test.evil.com/', '/dash\tboard',
    '/.//evil.com', '/%2e//evil.com', '/a/..//evil.com', '/..//evil.com'])('rejects %s', (v) =>
    expect(safeReturnUrl(v as string, origin)).toBe('/dashboard'));

  it('returns path+search+hash, never an absolute URL', () =>
    expect(safeReturnUrl('/dashboard/claims/1?a=1#h', origin)).toBe('/dashboard/claims/1?a=1#h'));

  it('never returns to /auth/* (avoids loops and nested returnUrl)', () =>
    expect(safeReturnUrl('/auth/login?returnUrl=%2F%2Fevil.com', origin)).toBe('/dashboard'));
});

describe('loginUrlFor', () => {
  it('encodes the path', () =>
    expect(loginUrlFor('/dashboard/claims/1?x=1')).toBe('/auth/login?returnUrl=%2Fdashboard%2Fclaims%2F1%3Fx%3D1'));
});
