# Claims API contract (assumed — to be built in the backend repo)

The frontend (`lib/claims.ts`) is written against this contract. Nothing here exists yet.
Field keys and the per-type schema live in `lib/claims.config.ts`; the backend must validate the same rules.

## Endpoints (all authenticated, same `Bearer` auth as `/users`)

### `GET /claims`
- Airline user: only claims where `airlineId == user.airlineId`.
- `SUPER_ADMIN` (see `CLAIMS_VIEW_ALL_ROLES`): all claims.
- Response: `{ success: true, data: Claim[] }`.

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

### `GET /claims/:id`
Used by the claim detail page. Same scoping as the list; 403/404 are shown as "Claim not found".

### `PATCH /claims/:id/status` (exists in the backend)
ARTS only (`SUPER_ADMIN`; others get 403). Body: `{ status, note?, internal }`. Creates a timeline event and returns `{ success, data: Claim }`.
- The detail page sends any note typed there as an **internal note** (`internal: true`); with no note it sends `internal: false`.
- `internal` applies to the whole event: airline users must not receive it in `GET /claims` or `GET /claims/:id` (not only hidden in the UI). The new `status` value itself stays visible to them.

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
