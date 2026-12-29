# Claims API contract

Live source of truth: [Swagger](https://admin-webapp-backend.onrender.com/api-docs).
The list, detail and status change follow that spec. The wizard still does not submit (`CLAIMS_SUBMIT_ENABLED` is false); the POST body below is the old placeholder, not Swagger `ClaimForm`.

## Endpoints (all authenticated, same `Bearer` auth as `/users`)

### `GET /claims`
- Airline user: only claims where `airlineId == user.airlineId`.
- `SUPER_ADMIN` (see `CLAIMS_VIEW_ALL_ROLES`): all claims.
- Query (confirmed in Swagger): `status`, `type` (`majorLoss` for major loss), `q`, `page`, `pageSize` (max 100), `airlineId` (SUPER_ADMIN only).
- `q` searches claim number, registration, reporter name and location.
- Response: `{ success, data: Claim[], count, page, pageSize, totalPages }`.
- `dateFrom`, `dateTo`: see "Incident-date range" at the end.

### `POST /claims`
Headers: `Idempotency-Key: <uuid>` (required). Same key + same user => return the **original** claim (200), never create a second.

Body: `{ type, data, attachments }`
```json
{
  "type": "incident | major_loss | injuries | liability",
  "data": { "reporter_name": "...", "company": "<airlineId>", "incident_datetime": "2026-12-01T10:00", "...": "..." },
  "attachments": [{ "fieldKey": "photos", "fileName": "a.jpg", "contentType": "image/jpeg", "size": 1000, "storagePath": "<requestId>/photos/0-a.jpg", "uploadedAt": "ISO" }]
}
```
Server must:
- Derive `airlineId/airlineCode/airlineName` from `data.company` (must be an active airline), `createdBy` from the token, `status = "open"`.
- Reject `company` of another airline? **No** — editable by design; just record `createdBy`.
- Validate `data` against the type's schema (required, conditionals, formats, ranges); drop keys not in the schema.
- Generate `claimNumber` = `<airline.code>-<TYPE_ABBR[type]>-<seq 4 digits zero-padded>` with an **atomic counter per (airline, type)** (DB transaction / `UPDATE ... RETURNING`, or sequence row with unique constraint). Abbreviations are PENDING ARTS (`CLAIM_TYPE_ABBR`).
- Response `201 { success: true, data: Claim }`.

### `GET /claims/:id` — confirmed (backend Swagger)
Used by the detail page and by the post-change refresh. Same scoping as the list; 403 (access denied) and 404 are shown as "Claim not found".

### `PATCH /claims/:id/status` — confirmed (backend Swagger, `/api-docs`)
Body: `{ "status": "<ClaimStatus>", "expectedStatus": "<ClaimStatus>", "note": string | null }`. `expectedStatus` is the status last read.
- ARTS only (`SUPER_ADMIN`); 403 otherwise. Creates a timeline event. Returns `{ success, data: Claim }`.
- Allowed moves: `open → inReview`; `inReview → awaitingYou | settled | closed`; `awaitingYou → inReview | settled | closed`; `settled → closed`; `closed` has none.
- `note` is optional (max 2000 chars; with no note the body sends `note: null`) and always an **internal note**, saved with the status in the same request. Airline users must not receive it in `GET /claims` or `GET /claims/:id` (not only hidden in the UI); the real backend returns it to ARTS as `events[].internalNote.body`. The new `status` stays visible to airline users.
- A stale `expectedStatus` returns 409 with `currentStatus`. Other errors: non-2xx with `{ error }` (or `{ message }`).

> Note: the rest of this document predates the real Swagger (e.g. claim number `ARTS-YYYY-NNNNNN`, `majorLoss`, `form` shape). Treat `/api-docs` as the source of truth.

## Claim
`{ id, claimNumber (unique), type, status, airlineId, airlineCode, airlineName, createdBy, createdAt, updatedAt, data, attachments }`

## Access rule (enforce in API **and** DB/RLS)
Airline users must never read a claim of another airline, by id or by query. Return 404 for foreign ids.

## Storage
Bucket `claim-attachments` (Supabase Storage), path `<requestId>/<fieldKey>/<index>-<filename>`.
- Authenticated users may insert; read only via signed URLs scoped by the API.
- Limits enforced server-side too (photos: JPG/PNG, 10 files, 10 MB each; PENDING ARTS for other_files).
- Files are uploaded before `POST /claims`; a cleanup job should delete objects whose `requestId` never produced a claim (orphans after an abandoned submit).

## Backend tests to write there
Concurrent POSTs produce unique `claimNumber`s; same `Idempotency-Key` returns one claim; airline A cannot GET/list airline B claims; SUPER_ADMIN lists all.

## Incident-date range on `GET /claims` — confirmed (backend Swagger)
`dateFrom` / `dateTo` (`YYYY-MM-DD`). The portal sends them from the `from` / `to` URL params.
- Swagger documents `dateFrom` and `dateTo`. Assumed (the spec does not spell out the comparison): inclusive, applied to `lossDate`, claims without `lossDate` excluded, `dateFrom > dateTo` => 400.
- Swagger `ClaimListResponse` documents `{ success, data, count, page, pageSize, totalPages }`; the portal is built on it. The endpoint description also says airline users get cursor pagination (`cursor`, `limit`), but no cursor response shape is documented, so it is not implemented. Ask backend to document it if airline users need paging.

## Claim messages (PROPOSED) — C2-E3.1

Checked against the Swagger on 2026-12-29.

**Exists today:** `GET /claims/:id/messages` (and `messages` inside `GET /claims/:id`). `ClaimMessage`: `{ id, direction: "inbound" | "outbound", senderEmail, body, createdAt }`. The response envelope is not in the Swagger; seen against the real server on 2026-12-29: `{ success, data: ClaimMessage[], count }` (empty list, so the item fields are still unverified). The endpoint description says "Clients never write messages": this story changes that.

Everything below is **PROPOSED** (not built).

### `POST /claims/:id/messages`
- Headers: `Idempotency-Key: <uuid>` (required). Body: `{ "body": string }` (max 2000, PENDING ARTS).
- Same key + same user + same claim => the original message (200), never a second one.
- 201/200: `{ success, data: { id, body, status: "sent" | "failed", createdAt } }`.
- 403/404: no access to the claim. 400/422: empty or too long.
- Email failure: the message stays saved as `failed`; 502 `{ data: { id, status: "failed" } }`.

### `POST /claims/:id/messages/:messageId/retry`
Re-sends the email of a `failed` message. Idempotent: retrying a `sent` message sends nothing and returns it. Same response and errors as above.

### `GET /claims/:id/messages` (addition)
Add `status` so a `failed` message stays visible after reload. The portal lists every message whose `direction` is not `inbound` and assumes the user's messages are `outbound`.

### Backend responsibilities
Store the message, check claim access, send the email (claim number in the subject, claim-bound reply address), pick the recipient (assigned agent, else the airline's recipient emails), server-side idempotency, mark `failed`.

### Open questions
1. Who may write: airline users only (assumed, PENDING ARTS) or also ARTS?
2. Maximum length (2000 assumed, PENDING ARTS).
3. Is a user's message `outbound`? Are other users' messages on the same claim listed too?
4. Does "airline emails" mean `GET /claims/recipients`? What if the airline has none?
5. Should a closed claim accept messages?
