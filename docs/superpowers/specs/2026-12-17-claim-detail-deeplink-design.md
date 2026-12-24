# Claim detail: deep link, login return and on-click attachment download

## Intent
An ARTS user opens a claim from the list or from the link in a notification email
(`/dashboard/claims/<id>`) to review its information and attachments. The link must
work in any browser, including one with no session (login, then back to that claim).

## Acceptance criteria (from the user story)
1. ARTS user without session opens the email link, logs in, lands on that claim's detail.
2. Claim with attachments: clicking download gets the correct file.
3. Page open longer than the signed URL lifetime: download still works.
4. Non-existent ID shows a 404 page.
5. External `returnUrl` is ignored; user is sent to the portal start (`/dashboard`).

## Current state
- `app/dashboard/claims/[id]/page.tsx` exists; fields come only from `CLAIM_DETAIL_FIELDS`.
- Attachments link to `a.url`, a pre-signed URL rendered at load (forbidden by the story).
- No session guard in `app/dashboard/layout.tsx`; `fetchWithAuth` redirects to `/auth/login`
  without `returnUrl`; login always goes to `/dashboard`. Session lives in `localStorage`.
- Missing claim renders a red "Claim not found" card, not a 404.

## Approaches
**Session / return**
- **A (chosen): client-side guard.** Fits the current `localStorage` session; small change.
- B: move session to a cookie + Next middleware. Avoids a brief flash before redirect but
  reworks auth for the whole portal; out of scope.

**Download**
- **A (chosen): request the signed URL on click, then navigate a temporary `<a>` to it.**
  File is served by storage directly, no popup (works in Safari), no memory cost.
- B: fetch the file as a blob and save it. Guarantees filename but needs CORS on storage
  and loads large files into memory.

## Design
1. **Safe return URL helper** (`lib/returnUrl.ts`, unit tested): `safeReturnUrl(value)`
   returns the value only if it starts with `/`, does not start with `//` or `/\`, has no
   control characters, and `new URL(value, location.origin).origin === location.origin`;
   otherwise `'/dashboard'`. Also `loginUrlFor(pathWithSearch)` builds
   `/auth/login?returnUrl=<encoded>`.
2. **Dashboard guard** (`app/dashboard/layout.tsx`): on mount, if
   `!authService.isAuthenticated()`, `router.replace(loginUrlFor(pathname + search))` and
   render nothing (spinner) until checked, so protected content never flashes.
3. **401 path** (`lib/auth.ts` `fetchWithAuth`): both redirects to login include
   `returnUrl` built from the current `location.pathname + location.search`.
4. **Login** (`app/auth/login/page.tsx`): after success and in the "already authenticated"
   effect, `router.replace(safeReturnUrl(searchParams.get('returnUrl')))`. Wrap the
   `useSearchParams` consumer in `<Suspense>` as Next requires.
5. **Attachments** (`lib/claims.ts` + detail page): new
   `claimsService.getAttachmentUrl(claimId, attachmentId)` calling
   `GET /claims/{id}/attachments/{attachmentId}/url` through `fetchWithAuth` (so an expired
   access token is refreshed). The page never renders `a.url`; each attachment is a button
   that, on click, requests a fresh URL and clicks a temporary `<a href=url rel=noopener>`.
   Per-item loading state; inline error if the request fails. Nothing is cached.
6. **404**: detail page calls `notFound()` when `getById` returns `null` (404/403);
   add `app/dashboard/claims/[id]/not-found.tsx` with a "Claim not found" message and a
   link back to Claims. Other errors keep the existing error card.
7. **All client fields**: render `CLAIM_DETAIL_FIELDS` first in their order, then any
   remaining `claim.form` keys (not already shown, e.g. `time`) with a humanized label
   (`thirdPartyFoo` → "Third party foo").

## Non-goals
Server-side session/middleware; changing how attachments are uploaded; the
`expectedStatus` change the Swagger now requires on `PATCH /claims/{id}/status`
(separate fix).

## Left to the builder / assumptions
- The Swagger does not document the response of the signed-URL endpoint. Read
  `data.url` (fall back to `data.signedUrl` / `url`); confirm against the real response.
- Tests: `safeReturnUrl` cases (`/dashboard/claims/1` ok; `//evil.com`, `/\evil.com`,
  `https://evil.com`, `javascript:...`, empty → `/dashboard`), extra-field labelling,
  `getAttachmentUrl` calling the right endpoint each click.
