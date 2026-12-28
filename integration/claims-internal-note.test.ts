/**
 * Integration (real backend): an internal note saved by ARTS never reaches the airline client through the API.
 * Opt-in: runs only when these env vars are set (otherwise skipped). See docs/claims-internal-note-integration.md.
 *   CLAIMS_IT_API_URL        e.g. https://<backend>/api   (use a TEST environment: this changes a claim's status)
 *   CLAIMS_IT_ARTS_TOKEN     access token of an ARTS (SUPER_ADMIN) user
 *   CLAIMS_IT_AIRLINE_TOKEN  access token of a user of the claim's airline
 *   CLAIMS_IT_CLAIM_ID       UUID or number of a test claim of that airline, not "closed"
 */
import { describe, expect, it } from 'vitest';
import { allowedTransitions } from '../lib/claims.logic';

const env = {
  api: process.env.CLAIMS_IT_API_URL,
  arts: process.env.CLAIMS_IT_ARTS_TOKEN,
  airline: process.env.CLAIMS_IT_AIRLINE_TOKEN,
  claim: process.env.CLAIMS_IT_CLAIM_ID,
};
const configured = Object.values(env).every(Boolean);

async function api(token: string, path: string, init: RequestInit = {}) {
  const res = await fetch(`${env.api}${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, ...(init.headers ?? {}) },
  });
  const text = await res.text();
  return { status: res.status, text, json: text ? JSON.parse(text) : null };
}

describe.skipIf(!configured)('internal note is never returned to the airline client (real backend)', () => {
  it('ARTS saves status + note in one PATCH; the airline API responses do not contain the note', { timeout: 60_000 }, async () => {
    const claimPath = `/claims/${encodeURIComponent(env.claim!)}`;

    const before = await api(env.arts!, claimPath);
    expect(before.status).toBe(200);
    const current: string = before.json.data.status;
    const next = allowedTransitions(current)[0];
    expect(next, `test claim is "${current}": it needs a status with an allowed next step (not closed)`).toBeTruthy();

    const note = `IT-NOTE-${Date.now()}-<script>alert(1)</script>`;
    const patch = await api(env.arts!, `${claimPath}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status: next, expectedStatus: current, note }),
    });
    expect(patch.status, patch.text).toBe(200);

    // ARTS sees the note on that event, stored as sent (plain text).
    const arts = await api(env.arts!, claimPath);
    expect(arts.json.data.status).toBe(next);
    // The backend returns it as events[].internalNote.body (older contract: events[].note).
    type Ev = { note?: string | null; internalNote?: { body?: string } | null };
    expect(arts.json.data.events.some((e: Ev) => e.internalNote?.body === note || e.note === note)).toBe(true);

    // Airline client: neither the detail nor the list carries the note, anywhere in the payload.
    const marker = note.slice(0, note.indexOf('<'));
    const detail = await api(env.airline!, claimPath);
    expect(detail.status).toBe(200);
    expect(detail.text).not.toContain(marker);
    expect((detail.json.data.events ?? []).some((e: { internal?: boolean; internalNote?: unknown }) => e.internal || e.internalNote)).toBe(false);

    // Search by number so the claim is surely in the response (otherwise "not contained" would prove nothing).
    const list = await api(env.airline!, `/claims?pageSize=100&q=${encodeURIComponent(arts.json.data.number)}`);
    expect(list.status).toBe(200);
    expect(list.json.data.some((c: { id: string }) => c.id === arts.json.data.id), 'test claim not found in the airline list').toBe(true);
    expect(list.text).not.toContain(marker);
  });
});

describe.runIf(!configured)('internal note integration (not configured)', () => {
  it('is skipped: set CLAIMS_IT_* env vars to run it against a test backend', () => {
    expect(configured).toBe(false);
  });
});
