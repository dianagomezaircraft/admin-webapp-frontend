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

### `GET /claims/:id/messages` — from the backend Swagger
Query: `limit` (default 20, max 50) and `before` (the previous `nextCursor`). Newest first. Marks the conversation as read for the caller.
Returns `{ success, data: ClaimMessage[], count, hasMore, nextCursor }` with `{ id, direction: "inbound" | "outbound", status, senderEmail, body, createdAt }`. The portal reads every page and shows it to ARTS only.
- `inbound` is the ARTS agent's reply; `outbound` is an email from the airline.
- `status`: `"sending" | "sent" | "delivered" | "failed"`. Email replies arrive as `delivered`. The portal shows nothing for any other value.

> Note: the rest of this document predates the real Swagger (e.g. claim number `ARTS-YYYY-NNNNNN`, `majorLoss`, `form` shape). Treat `/api-docs` as the source of truth.

### `GET /claims/agents?active=true` — confirmed (backend Swagger)
ARTS only; airline users receive 403. `active=true` omits inactive agents.
- The response body is not in the Swagger; seen against the real server: `{ success, data: [{ id, email, name, active }], count }`. `name` is nullable (`AuthorizedAgent`): the portal then shows the email.

### `PATCH /claims/:id/agent` — confirmed (backend Swagger)
ARTS only. Body: `{ "agentId": "<uuid>", "expectedAgentId": "<uuid>" | null }`. `expectedAgentId` is `assignedTo.id` as last read (`null` if unassigned).
- Does not change the claim status. Creates the history event `Agent assigned` with `createdByUser` and `assignedAgent: { id, name }`.
- Assigning the same agent again creates no second event.
- 200 (not in the Swagger; seen against the real server on 2026-12-30): `{ success: true, message, data: Claim }` with `data.assignedTo: { id, name, email }`.
- Repeating the body with a stale `expectedAgentId` (retry after a lost response) returns **409** even though `currentAgent` is the requested agent. No second event is created. The portal treats that case as success.

| Response | Meaning | Portal |
|---|---|---|
| 403 | Airline user | "No permission" |
| 404 | Claim not found | Generic "couldn't assign" |
| 422 `code: AGENT_INACTIVE` | Agent is inactive | Says so, reloads the agent list |
| 422 `code: AGENT_NOT_FOUND` | Unknown agent | Says so, reloads the agent list |
| 409 with `currentAgent` (other than the requested one) | Another user changed the agent first | Shows `currentAgent`, re-reads the claim |

Airline claim responses omit `assignedTo` and the assignment event.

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

## Claim messages (PROPOSED) — C2-E3.1 / C2-E3.2

Checked against the Swagger on 2026-12-29.

**Exists today:** `GET /claims/:id/messages` (and `messages` inside `GET /claims/:id`). `ClaimMessage`: `{ id, direction: "inbound" | "outbound", senderEmail, body, createdAt }`. The response envelope is not in the Swagger; seen against the real server on 2026-12-29: `{ success, data: ClaimMessage[], count }` (empty list, so the item fields are still unverified). The endpoint description says "Clients never write messages": this story changes that.

Everything below is **PROPOSED** (not built).

### `POST /claims/:id/messages`
- Headers: `Idempotency-Key: <uuid>` (required). Body: `{ "body": string }` (max 2000, PENDING ARTS).
- Same key + same user + same claim => the original message (200), never a second one.
- 201/200: `{ success, data: Message }` (see *Delivery status*).
- 403/404: no access to the claim. 400/422: empty or too long.
- Email failure: the message stays saved as `failed`; 502 `{ data: { id, status: "failed" } }`.

### Delivery status (C2-E3.2)
| `status` | Meaning | Badge |
|---|---|---|
| `sending` | Saved, being sent | Sending (gray) |
| `sent` | Accepted by the mail server, delivery not confirmed yet | Sent (blue) |
| `delivered` | The delivery webhook confirmed it (final) | Delivered (green) |
| `failed` | Bounce or send failure | Failed (red) |

`Message`: `{ id, body, status, attempts, maxAttempts, canRetry, failureReason?, createdAt, updatedAt }` (plus the existing `direction`, `senderEmail`).

- `canRetry` is decided by the server. If absent, the portal uses `status == "failed" && attempts < maxAttempts`. A `delivered` message never offers Retry.
- Missing `attempts` = 1, missing `maxAttempts` = 3 (PENDING ARTS). An unknown `status` is shown with a readable name, no Retry. No `status` = no badge.
- `failureReason` is shown to the user as is: it must be a user-safe sentence, not raw SMTP output.
- `updatedAt` (ISO 8601, UTC) must change with every status change: the portal uses it to discard out-of-order answers.
- While any message is `sending` or `sent`, the portal re-reads `GET /claims/:id/messages` every 10 s.

### `POST /claims/:id/messages/:messageId/retry`
Only for `failed` messages with `attempts < maxAttempts`.
- 200: `{ success, data: Message }` with `status: "sending"` and `attempts + 1`.
- 409: not retryable (delivered, already sending, or maximum reached): `{ success: false, error, data: Message }` with the current message.
- 403/404: no access.
- A repeated request (double click, network retry) must not count two attempts: once the first one moves the message out of `failed`, the second gets 409.

### `GET /claims/:id/messages` (addition)
Return the `Message` fields above so status survives a reload. The portal lists every message whose `direction` is not `inbound` and assumes the user's messages are `outbound`.

### Backend responsibilities
Store the message, check claim access, send the email (claim number in the subject, claim-bound reply address), pick the recipient (assigned agent, else the airline's recipient emails), server-side idempotency, mark `failed`, receive the delivery/bounce webhook (C1-E3.2.5) and map it to `delivered`/`failed`, count attempts, enforce the maximum and never re-send a delivered message.

### Open questions
1. Who may write: airline users only (assumed, PENDING ARTS) or also ARTS?
2. Maximum length (2000 assumed, PENDING ARTS).
3. Is a user's message `outbound`? Are other users' messages on the same claim listed too?
4. Does "airline emails" mean `GET /claims/recipients`? What if the airline has none?
5. Should a closed claim accept messages?
6. Maximum delivery attempts (3 assumed, PENDING ARTS), and does the first send count as attempt 1 (assumed yes)?
7. The Swagger only has the inbound webhook (`/api/webhooks/inbound-email`, `email.received`). Where are the delivery/bounce events (C1-E3.2.5) received?
8. Can a message stay in `sent` forever (no webhook)? Should the server expire it to `failed`?
