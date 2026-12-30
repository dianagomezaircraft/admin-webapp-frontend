# Internal Note on Status Change Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Status change with internal note works against the real backend contract, keeps the note on failure, and is proven by component and integration tests.

**Architecture:** Pure rules in `lib/claims.logic.ts` (transitions, request body), transport in `lib/claims.ts` (409 → `StatusConflictError`), UI flow in a new `ClaimStatusChange` component with an injected `submit`, page only wires service + refresh.

**Tech Stack:** Next.js 16, React 19, TS, Vitest (+ jsdom/Testing Library for components).

**Spec:** `docs/superpowers/specs/2026-12-17-claim-internal-note-design.md`

## Global Constraints
- Body exactly `{ status, expectedStatus, note }`; `note` trimmed, `null` when empty; max 2000 (`INTERNAL_NOTE_MAX`).
- Notes always rendered as text (no `dangerouslySetInnerHTML`).
- `npm test` green before every commit.

## Review Focus
1. Conflict (409) whose body has `currentStatus` at top level or under `data` → both understood. Test in Task 2.
2. Conflict then retry → second request uses the new `expectedStatus`. Test in Task 3.
3. Note of exactly 2000 chars accepted, 2001 blocked (paste bypasses `maxLength`). Test in Task 1 + Task 3.
4. Status not in the known list (future backend value) → select still shows it, offers no transitions. Test in Task 1.
5. Double click on Confirm → one request. Test in Task 3.

---

### Task 1: Transition rules and request body
**Files:** Modify `lib/claims.logic.ts`, `lib/claims.logic.test.ts`
**Produces:** `STATUS_TRANSITIONS: Record<string, string[]>`; `nextStatuses(current: string): string[]`;
`buildStatusUpdate(current, status, note)` → `{ ok: true; body: StatusUpdateBody } | { ok: false; error }` where
`StatusUpdateBody = { status: string; expectedStatus: string; note: string | null }`.
- [ ] Tests: `nextStatuses('inReview')` = `['awaitingYou','settled','closed']`, `nextStatuses('closed')` = `[]`, unknown → `[]`;
  body includes `expectedStatus: current` and no `internal`; disallowed transition → `{ ok:false, error:'This status change is not allowed' }`; 2000 ok / 2001 rejected.
- [ ] Run → FAIL; implement; run → PASS; commit.

### Task 2: Service sends the new body and reports conflicts
**Files:** Modify `lib/claims.ts`, `lib/claims.test.ts`
**Produces:** `class StatusConflictError extends Error { currentStatus: string | null }`; `updateStatus(id, body: StatusUpdateBody): Promise<string | null>`.
- [ ] Tests: PATCH body equals `{ status, expectedStatus, note }`; 409 `{ error, currentStatus:'settled' }` and 409 `{ data:{ currentStatus:'settled' } }` → rejects `StatusConflictError` with `currentStatus 'settled'`.
- [ ] Run → FAIL; implement; run → PASS; commit.

### Task 3: ClaimStatusChange component
**Files:** Create `components/claims/ClaimStatusChange.tsx`, `components/claims/ClaimStatusChange.test.tsx`; modify `app/dashboard/claims/[id]/page.tsx` (remove inline modal/select/confirm logic, use component).
**Props:** `{ claimNumber: string; currentStatus: string; submit: (body: StatusUpdateBody) => Promise<void>; onConflict: (currentStatus: string) => void }`.
`submit` resolves when saved (page refreshes the claim inside it), rejects on error.
- [ ] Tests (jsdom): options = current + allowed transitions; textarea `maxLength=2000` and counter `n / 2000`;
  submit rejects → modal still open, textarea value unchanged, alert "We couldn't update the status. Please try again.";
  `StatusConflictError('settled')` → alert mentions "Settled", `onConflict('settled')` called, note kept;
  after rerender with `currentStatus='settled'` a retry sends `expectedStatus:'settled'`; double click → one submit.
- [ ] Run → FAIL; implement; run → PASS; page wiring; `npx tsc` + suite; commit.

### Task 4: Note with HTML is text
**Files:** `components/claims/ClaimHistory.test.tsx`
- [ ] Test: note `<img src=x onerror=alert(1)><script>alert(1)</script>` renders escaped (`&lt;script&gt;`), no `<script` in markup. (Behaviour exists: test must pass; mutate once to see it fail.) Commit.

### Task 5: Dummy mode follows the contract
**Files:** `lib/mockApi.ts`, `lib/mockApi.test.ts`
- [ ] Tests: missing/wrong `expectedStatus` → 409 `{ error, currentStatus }`; disallowed transition → 400; note stored as internal event.
- [ ] Run → FAIL; implement; run → PASS; commit.

### Task 6: Integration test (real backend, opt-in)
**Files:** Create `integration/claims-internal-note.test.ts`, `docs/claims-internal-note-integration.md`; `package.json` script `test:integration`; vitest default run must skip it when env is missing.
Env: `CLAIMS_IT_API_URL`, `CLAIMS_IT_ARTS_TOKEN`, `CLAIMS_IT_AIRLINE_TOKEN`, `CLAIMS_IT_CLAIM_ID` (claim of that airline).
- [ ] Test: ARTS GET → pick first `nextStatuses`; PATCH with note `IT-NOTE-<timestamp>`; ARTS GET contains note in an internal event;
  airline `GET /claims/{id}` and `GET /claims?pageSize=100` raw JSON text does not contain the note, and no event has `internal: true`.
- [ ] Verify skipped without env; commit.
