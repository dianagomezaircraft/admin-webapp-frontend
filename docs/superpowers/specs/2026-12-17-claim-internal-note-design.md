# Internal note on status change (depends on C1-E6.3.1)

## Intent
An ARTS user adds an internal note when changing a claim's status, to leave context for the team
without ever exposing it to the client (app or API).

## Acceptance criteria
1. Change with note → note saved with that event and visible in the admin portal.
2. Client (app/API) never receives the note in the response — not just hidden in the UI.
3. Status change fails → note not saved, text kept in the form.
4. Note with HTML/scripts → shown as text.

## Current state (commit ecf9ea1)
Textarea in the confirm modal ("Only visible to ARTS", max 2000), sent in the same PATCH, modal stays open
with the text on error, `ClaimHistory` renders the note as plain text. Gaps found against the backend Swagger:
- `PATCH /claims/{id}/status` requires `expectedStatus` (the status last read); the portal does not send it.
  It also sends `internal`, which the backend does not define (every note is internal there).
- Wrong `expectedStatus` → 409 with the real `currentStatus`; the portal shows a generic error.
- Allowed transitions: open → inReview; inReview → awaitingYou | settled | closed;
  awaitingYou → inReview | settled | closed; settled → closed; closed → none. The select offers every status.

## Approaches (approved)
- Body `{ status, expectedStatus, note }` (note `null` when empty; limit 2000 = backend `maxLength`).
- 409: show "Another user already changed the status to X", update the status on screen, keep the note.
- Select offers only allowed transitions (closed → select disabled).
- Extract the select + modal + submit flow into `components/claims/ClaimStatusChange.tsx` so it can be
  component-tested; add a visible character counter.
- Integration test against the real backend, run only when test tokens are configured (skipped otherwise):
  ARTS changes status with a unique note; airline token's `GET /claims/{id}` and `GET /claims` must not
  contain the note. Needs backend coordination (test env, tokens, a test claim).
- Dummy mode (`lib/mockApi.ts`) follows the same rules (expectedStatus, transitions, 409).

## Non-goals
Manual review of the Flutter app's network response (pending, separate).
