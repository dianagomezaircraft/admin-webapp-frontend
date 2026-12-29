# Dummy data mode (mock API)

Lets QA run the portal without the real backend. Every API call is answered in the browser by
`lib/mockApi.ts`; nothing reaches the network. A yellow "Dummy data mode" banner is shown on every page.

## Turn it on / off

Create `.env.local` (git-ignored) with:

```
NEXT_PUBLIC_USE_MOCK_API=true
```

Restart `npm run dev`. Remove the line (or set `false`) and restart to use the real backend again.
`NEXT_PUBLIC_*` values are baked in at build time: never set this variable in Vercel.

## What it simulates

- **Login**: any email and password log in as an ARTS user (`SUPER_ADMIN`). Token refresh and logout work.
- **Claims**
  | Claim | Type / status | Use it to test |
  |---|---|---|
  | `ARTS-000001` | Incident, In review | Several attachments (PDF, image, text), every detail field, a field without a configured label (`Runway condition`), internal note in History |
  | `ARTS-000002` | Liability, Open | Claim **without** attachments |
  | `ARTS-000003` | Major loss, Settled | One attachment, full status history |
  | `ARTS-000004` | Incident, Open | Second claim of `Ana Agent`, to combine the agent and status filters |
  | `ARTS-999999` or any unknown id | — | 404 page |
  Claims can also be opened by UUID (`00000000-0000-4000-8000-000000000001` …`004`).
- **Assigned agent** (proposed, the real API does not filter by it yet): `Ana Agent` has 000001 and 000004, `Luis Agent`
  (inactive) has 000003, `Sara Agent` has none and 000002 is unassigned.
- **List filters**: search, type, status, airline, incident dates and agent.
- **Attachments**: `GET /claims/{id}/attachments/{attachmentId}/url` returns a new "signed" URL on every click
  (`/mock-files/<file>?token=…&expires=…`) pointing at dummy files in `public/mock-files/`.
- **Status change**: works in memory, including internal notes. A page reload resets the data.
- Any other dashboard endpoint returns an empty list.

## Simulating an expired session (QA-04)

In DevTools → Application → Local Storage, delete `accessToken` only and click an attachment: the portal refreshes
the token and the download still works.
