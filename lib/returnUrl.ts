// Single gate against open redirect: only internal portal paths may be used as a post-login target.
export const DEFAULT_AFTER_LOGIN = '/dashboard';

// Control characters or backslashes (raw or percent-encoded) can trick URL parsers into another host.
const UNSAFE = /[\u0000-\u001f\u007f\\]/;

export function safeReturnUrl(value: string | null | undefined, origin: string): string {
  if (!value || !value.startsWith('/') || value[1] === '/' || value.startsWith('/auth/')) return DEFAULT_AFTER_LOGIN;
  try {
    if (UNSAFE.test(value) || UNSAFE.test(decodeURIComponent(value))) return DEFAULT_AFTER_LOGIN;
    const url = new URL(value, origin);
    // Validate the normalized result too: dot segments ('/.//evil.com') collapse into a protocol-relative '//evil.com'.
    const result = url.pathname + url.search + url.hash;
    if (url.origin !== origin || url.pathname.startsWith('/auth/') || url.pathname.startsWith('//')) return DEFAULT_AFTER_LOGIN;
    if (new URL(result, origin).origin !== origin) return DEFAULT_AFTER_LOGIN;
    return result;
  } catch {
    return DEFAULT_AFTER_LOGIN;
  }
}

export const loginUrlFor = (pathWithSearch: string) => `/auth/login?returnUrl=${encodeURIComponent(pathWithSearch)}`;
