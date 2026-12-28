# Claim Detail Deep Link Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An ARTS user can open `/dashboard/claims/<id>` from the list or an email link in any browser, log in and come back, see every field the client sent, and download attachments through a signed URL requested at click time.

**Architecture:** Client-side session guard + validated `returnUrl` (session is in `localStorage`). A pure `safeReturnUrl` helper is the single gate against open redirect. Attachments request `GET /claims/{id}/attachments/{attachmentId}/url` on each click via `fetchWithAuth` (which refreshes expired tokens). Missing claims call Next's `notFound()`.

**Tech Stack:** Next.js 16 (App Router, client components), React 19, TypeScript, Vitest (node environment, no DOM — test pure functions and services; stub globals with `vi.stubGlobal`).

**Spec:** `docs/superpowers/specs/2026-12-17-claim-detail-deeplink-design.md`

## Global Constraints

- Portal start (fallback for any rejected `returnUrl`): `/dashboard`.
- Login URL shape: `/auth/login?returnUrl=<encodeURIComponent(path + search)>`.
- Never render, store or cache a signed URL; request it on every click.
- UI copy in English (matches the rest of the portal).
- Run `npm test` and `npm run lint` before each commit; all existing 56 tests must keep passing.

## Review Focus

1. `returnUrl` encoded twice or containing its own `?returnUrl=` (user bounced twice) → still lands on the claim, never loops. Test in Task 1 (`decodes once; nested returnUrl stays internal`).
2. Already-logged-in user opening `/auth/login?returnUrl=/dashboard/claims/1` → goes straight to the claim, not `/dashboard`. Covered in Task 2 step (login effect uses the same helper).
3. Access token expired while the page sat open; refresh token valid → download still works (refresh path of `fetchWithAuth`). Test in Task 3 (`requests a new URL on every call`) + manual check in Task 5.
4. Refresh token also expired → login, then back to the same claim (not `/dashboard`). Test in Task 2 (`fetchWithAuth redirects to login with returnUrl`).
5. Signed URL served inline (no `Content-Disposition: attachment`) → same-tab anchor would navigate away from the claim. Manual check in Task 5; if it happens, switch `openDownload` to pre-opening a tab (`window.open('', '_blank')` synchronously in the click handler, set `opener = null`, then assign `location.href`).

---

### Task 1: Safe return URL helper

**Files:**
- Create: `lib/returnUrl.ts`
- Test: `lib/returnUrl.test.ts`

**Interfaces:**
- Produces: `DEFAULT_AFTER_LOGIN = '/dashboard'`; `safeReturnUrl(value: string | null | undefined, origin: string): string`; `loginUrlFor(pathWithSearch: string): string`.

- [ ] **Step 1: Write the failing tests** (`origin = 'https://portal.test'`)

```ts
it.each(['/dashboard/claims/1', '/dashboard/claims/ARTS-000001?tab=x'])('keeps internal path %s', (v) =>
  expect(safeReturnUrl(v, origin)).toBe(v));
it.each([null, undefined, '', 'dashboard', '//evil.com', '/\\evil.com', '/\\/evil.com', 'https://evil.com/x',
  'javascript:alert(1)', '/%0d%0aevil', ' /dashboard', 'https://portal.test.evil.com/'])('rejects %s', (v) =>
  expect(safeReturnUrl(v as string, origin)).toBe('/dashboard'));
it('returns path+search+hash, never an absolute URL', () =>
  expect(safeReturnUrl('/dashboard/claims/1?a=1#h', origin)).toBe('/dashboard/claims/1?a=1#h'));
it('nested returnUrl stays internal', () => {
  const v = '/auth/login?returnUrl=%2F%2Fevil.com';
  expect(safeReturnUrl(v, origin)).toBe('/dashboard'); // never send to /auth/* (avoids loops)
});
it('loginUrlFor encodes the path', () =>
  expect(loginUrlFor('/dashboard/claims/1?x=1')).toBe('/auth/login?returnUrl=%2Fdashboard%2Fclaims%2F1%3Fx%3D1'));
```

- [ ] **Step 2: Run** `npx vitest run lib/returnUrl.test.ts` — expected FAIL (module not found).

- [ ] **Step 3: Implement in `lib/returnUrl.ts`.** Reject unless: string starts with `/`, second char is not `/` or `\`, no control chars or `\` anywhere (`/[\u0000-\u001f\\]/`), not starting with `/auth/`, and `new URL(v, origin).origin === origin`. Return `pathname + search + hash` of the parsed URL. Wrap `new URL` in try/catch → fallback.

- [ ] **Step 4: Run** the test file — expected PASS.

- [ ] **Step 5: Commit** `feat(auth): add safeReturnUrl helper against open redirect`.

### Task 2: Login round trip (guard, 401 redirect, login)

**Files:**
- Modify: `app/dashboard/layout.tsx` (guard), `lib/auth.ts:166-226` (`fetchWithAuth` redirects), `app/auth/login/page.tsx` (post-login redirect)
- Test: `lib/auth.test.ts` (new)

**Interfaces:**
- Consumes: `safeReturnUrl`, `loginUrlFor`, `DEFAULT_AFTER_LOGIN` from `lib/returnUrl.ts`.
- Produces: `redirectToLogin(): void` exported from `lib/auth.ts` — sets `window.location.href = loginUrlFor(location.pathname + location.search)`.

- [ ] **Step 1: Write the failing test** in `lib/auth.test.ts`: stub `localStorage` (empty map), `document` (`{ cookie: '' }`), `window`/`location` (`{ pathname: '/dashboard/claims/abc', search: '', href: '' }`), and `fetch` resolving `{ status: 401 }`. Assert `await expect(fetchWithAuth('/x')).rejects.toThrow()` and `window.location.href === '/auth/login?returnUrl=%2Fdashboard%2Fclaims%2Fabc'`.

- [ ] **Step 2: Run** `npx vitest run lib/auth.test.ts` — expected FAIL (href is `/auth/login`).

- [ ] **Step 3: Implement.**
  - `lib/auth.ts`: add `redirectToLogin()`; replace both `window.location.href = '/auth/login'` in `fetchWithAuth` with it.
  - `app/dashboard/layout.tsx`: `const [checked, setChecked] = useState(false)`; in a mount effect, if `!authService.isAuthenticated()` → `router.replace(loginUrlFor(pathname + window.location.search))`, else `setChecked(true)`. Until `checked`, render a centered `Loader2` spinner instead of the layout (no protected content flashes).
  - `app/auth/login/page.tsx`: compute target with `safeReturnUrl(new URLSearchParams(window.location.search).get('returnUrl'), window.location.origin)` inside the submit handler and the already-authenticated effect; use `router.replace(target)` in both (replaces `router.push('/dashboard')`). Reading `window.location` in handlers/effects avoids `useSearchParams` + `<Suspense>`.

- [ ] **Step 4: Run** `npm test` — expected PASS (57+ tests).

- [ ] **Step 5: Commit** `feat(auth): return to the requested page after login`.

### Task 3: Attachment download with on-click signed URL

**Files:**
- Modify: `lib/claims.ts` (service), `app/dashboard/claims/[id]/page.tsx` (Attachments card)
- Test: `lib/claims.test.ts`

**Interfaces:**
- Produces: `claimsService.getAttachmentUrl(claimId: string, attachmentId: string): Promise<string>`.

- [ ] **Step 1: Write the failing tests** (in `describe('claimsService.getAttachmentUrl')`):
  - `GETs /claims/:id/attachments/:attachmentId/url` — mock `{ ok: true, json: async () => ({ data: { url: 'https://s/1' } }) }`; expect result `'https://s/1'` and URL matching `/\/claims\/c%201\/attachments\/a1\/url$/` for id `'c 1'` (encoded).
  - `accepts data.signedUrl and top-level url` — two cases return the URL.
  - `requests a new URL on every call` — two calls → `fetchWithAuth` called twice.
  - `throws when the response has no URL` and `throws the server message on error` (`{ ok: false, json: { message: 'Expired' } }` → rejects `'Expired'`).

- [ ] **Step 2: Run** `npx vitest run lib/claims.test.ts` — expected FAIL.

- [ ] **Step 3: Implement.**
  - Service: `fetchWithAuth` GET, `fail()` on non-OK, return first string of `json.data?.url ?? json.data?.signedUrl ?? json.url`; else throw `'Download link unavailable'`.
  - Page: remove `a.url` usage (the field stays in the `Claim` type but is never read). Each attachment name becomes a `<button type="button">` (link styling). State `downloading: string | null` and `downloadError: { id: string; message: string } | null`. On click: ignore if already downloading that id; `getAttachmentUrl(claim.id, a.id)`; then `openDownload(url, a.name)` — module-level function creating `<a href=url download=name rel="noopener">`, appending, `.click()`, removing. Show `Loader2` next to the item while downloading; on error show inline red text "We couldn't download this file. Please try again." under that item.

- [ ] **Step 4: Run** `npm test` — expected PASS.

- [ ] **Step 5: Commit** `feat(claims): request signed attachment URL on click`.

### Task 4: Every client field + 404

**Files:**
- Modify: `lib/claims.logic.ts`, `app/dashboard/claims/[id]/page.tsx`
- Create: `app/dashboard/claims/[id]/not-found.tsx`
- Test: `lib/claims.logic.test.ts`

**Interfaces:**
- Produces: `humanizeKey(key: string): string`; `claimFormRows(form: Record<string, string | boolean | null> | null | undefined, known: { key: string; label: string }[], skip?: string[]): { label: string; value: string | boolean }[]`.

- [ ] **Step 1: Write the failing tests:**
  - `humanizeKey('thirdPartyFoo') === 'Third party foo'`, `humanizeKey('other_files') === 'Other files'`.
  - `claimFormRows({ email: 'a@b', zeta: 'z', time: '10:00', empty: '', nil: null }, [{ key: 'email', label: 'Email' }], ['time'])` → `[{ label: 'Email', value: 'a@b' }, { label: 'Zeta', value: 'z' }]` (known first in config order, then extras in form order; skipped, empty and null dropped; `false` kept).

- [ ] **Step 2: Run** `npx vitest run lib/claims.logic.test.ts` — expected FAIL.

- [ ] **Step 3: Implement.**
  - `lib/claims.logic.ts`: the two functions above (booleans are returned raw; the page's existing `show()` turns them into Yes/No).
  - Page: build `rows` from Airline + Date/time rows, then `claimFormRows(claim.form, CLAIM_DETAIL_FIELDS, ['time'])` mapped through `show()`.
  - Page 404: track `notFoundClaim` state set when `getById` resolves `null`; during render `if (notFoundClaim) notFound();` (import from `next/navigation`). The red error card stays for other errors.
  - `not-found.tsx`: card "Claim not found" + "The claim doesn't exist or you don't have access to it." + link "Back to Claims" (`/dashboard/claims`), same styles as the page.

- [ ] **Step 4: Run** `npm test` — expected PASS.

- [ ] **Step 5: Commit** `feat(claims): show all client fields and a real 404`.

### Task 5: Verify end to end

- [ ] **Step 1:** `npm test && npm run lint && npm run build` — all succeed.
- [ ] **Step 2:** Manual check with `npm run dev` against the backend, each acceptance criterion:
  1. Logged out, open `/dashboard/claims/<real id>` → login → lands on that claim. Repeat with the readable number (`ARTS-000001`).
  2. Click an attachment → correct file downloads, page stays on the claim (Review Focus 5). Inspect the network tab: no signed URL in the initial `GET /claims/:id` render; one `/url` request per click.
  3. Clear `accessToken` in localStorage (keep refresh token), click download → still works.
  4. `/dashboard/claims/00000000-0000-0000-0000-000000000000` → 404 page.
  5. `/auth/login?returnUrl=https://evil.com` and `?returnUrl=//evil.com` → after login lands on `/dashboard`.
  Record the real response shape of the `/url` endpoint and update `docs/claims-api-contract.md` with it.
- [ ] **Step 3: Commit** `docs(claims): document signed attachment URL endpoint`.
