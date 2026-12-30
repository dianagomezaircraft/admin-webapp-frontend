# Integration test: internal note never reaches the client

Test: `integration/claims-internal-note.test.ts` (user story "internal note on status change", criterion 2).
It talks to the **real backend** and changes a claim's status, so run it only against a test environment.

## What it checks
1. ARTS sends `PATCH /claims/{id}/status` with `{ status, expectedStatus, note }` (one request).
2. ARTS `GET /claims/{id}` shows the note on that event, stored as plain text.
3. With an **airline** token, `GET /claims/{id}` and `GET /claims?pageSize=100`:
   - the raw JSON does not contain the note text anywhere;
   - no event comes with `internal: true`.

## Needed from backend (coordination)
- A test environment URL.
- One ARTS (`SUPER_ADMIN`) user and one user of an airline, with their access tokens.
- A test claim of that airline whose status has an allowed next step (not `closed`).
  Each run moves it one step: open → inReview → awaitingYou/settled → closed. Reset it, or use a new claim, when it reaches `closed`.

## Run
```bash
CLAIMS_IT_API_URL=https://<test-backend>/api \
CLAIMS_IT_ARTS_TOKEN=<arts token> \
CLAIMS_IT_AIRLINE_TOKEN=<airline token> \
CLAIMS_IT_CLAIM_ID=<claim uuid or number> \
npm run test:integration
```
PowerShell: set each one with `$env:CLAIMS_IT_API_URL = '...'` before `npm run test:integration`.
Without these variables the test is skipped (it never fails `npm test`).

Never commit the tokens.

## Still manual (pending)
Check the network response the Flutter app receives for the same claim (no note, no internal event).
