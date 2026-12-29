import { buildMessagePayload, canSendClaimMessage } from './claims.logic';
import { MESSAGE_MAX_LENGTH } from './claims.config';
import { describe, expect, it } from 'vitest';
import { CLAIM_SCHEMAS, CLAIM_TYPES, type ClaimType } from './claims.config';
import {
  allowedStatusTransitions, allowedTransitions, buildClaimData, buildClaimNumber, buildHistory, buildStatusUpdate, canAccessClaim, canChangeClaimStatus, canViewAllClaims,
  formValuesDiffer, INTERNAL_NOTE_MAX, isValidClaimNumber, safeStorageFileName,
  validateAll, validateFile, validateStep, visibleEvents, visibleFields, type Values,
} from './claims.logic';

const NOW = new Date('2026-12-15T12:00:00Z');
const base: Values = {
  reporter_name: 'Carlos Mendoza', company: 'airline-aa', email: 'carlos@aa.com', phone: '+1 555 123 4567',
  incident_datetime: '2026-12-01T10:00', location: 'MIA', description: 'x'.repeat(30),
};
const required: Record<ClaimType, Values> = {
  incident: { ...base, incident_category: 'Weather', aircraft_registration: 'N723AV', damage_observed: 'No', injuries_involved: 'No' },
  major_loss: {
    ...base, loss_category: 'Engine', aircraft_registration: 'N723AV', aircraft_type: 'A320', flight_number: 'AA100',
    phase_of_operation: 'Landing', aircraft_status: 'Grounded', damage_description: 'Engine failure', third_party_involved: 'No', authorities_notified: 'No',
  },
  injuries: { ...base, injured_person_role: 'Crew', number_injured: '1', injury_severity: 'Minor', injury_description: 'Cut', medical_attention: 'None' },
  liability: {
    ...base, third_party_name: 'ACME', third_party_type: 'Company', third_party_damage: 'Dented car', amount_claimed: '100.50',
    claim_in_writing: 'Yes', legal_action: 'No',
  },
};

describe('required-only submission per type', () => {
  for (const t of CLAIM_TYPES) {
    it(`${t.id} validates with only required fields`, () => {
      expect(validateAll(t.id, required[t.id], NOW)).toEqual({});
    });
    it(`${t.id} fails when empty, and every key is unique in its schema`, () => {
      expect(Object.keys(validateAll(t.id, {}, NOW)).length).toBeGreaterThan(5);
      const keys = CLAIM_SCHEMAS[t.id].map((f) => f.key);
      expect(new Set(keys).size).toBe(keys.length);
    });
  }
});

describe('conditional fields', () => {
  const cases: [ClaimType, string, string, string][] = [
    ['incident', 'damage_observed', 'Yes', 'damage_description'],
    ['incident', 'injuries_involved', 'Yes', 'injuries_description'],
    ['incident', 'authorities_notified', 'Yes', 'authority_report_ref'],
    ['major_loss', 'third_party_involved', 'Yes', 'third_party_name'],
    ['major_loss', 'authorities_notified', 'Yes', 'authority_report_ref'],
    ['injuries', 'medical_attention', 'Hospital', 'hospital_name'],
    ['injuries', 'authorities_notified', 'Yes', 'authority_report_ref'],
    ['liability', 'legal_action', 'Yes', 'lawyer_name'],
    ['liability', 'authorities_notified', 'Yes', 'authority_report_ref'],
  ];
  for (const [type, key, yes, child] of cases) {
    it(`${type}: ${child} shows/hides on ${key}`, () => {
      const on = { ...required[type], [key]: yes, [child]: '' };
      const off = { ...required[type], [key]: yes === 'Yes' ? 'No' : 'None', [child]: 'stale' };
      expect(visibleFields(type, on).some((f) => f.key === child)).toBe(true);
      expect(visibleFields(type, off).some((f) => f.key === child)).toBe(false);
      expect(buildClaimData(type, off)).not.toHaveProperty(child); // hidden => not saved
      expect(validateAll(type, off, NOW)[child]).toBeUndefined(); // hidden => not required
      // lawyer_name is optional; every other child is required when shown
      if (child !== 'lawyer_name') expect(validateAll(type, on, NOW)[child]).toBe(`${CLAIM_SCHEMAS[type].find((f) => f.key === child)!.label} is required`);
    });
  }
});

describe('validation messages', () => {
  it('future date', () =>
    expect(validateAll('incident', { ...required.incident, incident_datetime: '2026-12-16T10:00' }, NOW).incident_datetime).toBe('Date and time of incident cannot be in the future'));
  it('invalid email', () =>
    expect(validateAll('incident', { ...required.incident, email: 'nope' }, NOW).email).toBe('Enter a valid email address'));
  it('description too short / too long', () => {
    expect(validateAll('incident', { ...required.incident, description: 'short' }, NOW).description).toBe('Description of what happened must be at least 20 characters');
    expect(validateAll('incident', { ...required.incident, description: 'x'.repeat(2001) }, NOW).description).toBe('Description of what happened must be 2000 characters or fewer');
    expect(validateAll('incident', { ...required.incident, description: 'x'.repeat(2000) }, NOW).description).toBeUndefined();
  });
  it('number_injured = 0 and non-integer', () => {
    expect(validateAll('injuries', { ...required.injuries, number_injured: '0' }, NOW).number_injured).toBe('Number of injured people must be 1 or more');
    expect(validateAll('injuries', { ...required.injuries, number_injured: '1.5' }, NOW).number_injured).toBe('Number of injured people must be a whole number');
  });
  it('negative amount / too many decimals', () => {
    expect(validateAll('liability', { ...required.liability, amount_claimed: '-5' }, NOW).amount_claimed).toBe('Amount claimed by the third party (USD) must be 0 or more');
    expect(validateAll('liability', { ...required.liability, amount_claimed: '1.234' }, NOW).amount_claimed).toBe('Amount claimed by the third party (USD) can have at most 2 decimal places');
  });
  it('amount_claimed is required for liability; estimated_loss_amount optional for major_loss', () => {
    expect(validateAll('liability', { ...required.liability, amount_claimed: '' }, NOW).amount_claimed).toBeDefined();
    expect(validateAll('major_loss', required.major_loss, NOW).estimated_loss_amount).toBeUndefined();
  });
  it('policy_number is optional', () => expect(validateStep('incident', 1, required.incident, NOW)).toEqual({}));
});

describe('buildClaimData', () => {
  it('stores numbers as numbers, drops empties and files', () => {
    const d = buildClaimData('liability', { ...required.liability, policy_number: '  ', photos: 'x' });
    expect(d.amount_claimed).toBe(100.5);
    expect(d).not.toHaveProperty('policy_number');
    expect(d).not.toHaveProperty('photos');
  });
});

describe('claim number', () => {
  it('follows XX-YYYY-ZZZZ and validates only against config', () => {
    expect(buildClaimNumber('AA', 'incident', 7)).toBe('AA-TMP1-0007');
    expect(isValidClaimNumber('AA-TMP1-0007')).toBe(true);
    expect(isValidClaimNumber('AAL-TMP4-1234')).toBe(true); // 3-char ATA code
    expect(isValidClaimNumber('AA-XXXX-0007')).toBe(false);
    expect(isValidClaimNumber('AA-TMP1-7')).toBe(false);
    expect(isValidClaimNumber('ARTS-2026-000123')).toBe(false); // obsolete format
  });
});

describe('attachments', () => {
  const img = { name: 'a.jpg', type: 'image/jpeg', size: 1000 };
  it('accepts valid photo', () => expect(validateFile(img, 'photos', 0)).toBeNull());
  it('rejects wrong type, oversize, and the 11th photo', () => {
    expect(validateFile({ ...img, name: 'a.pdf', type: 'application/pdf' }, 'photos', 0)).toMatch(/only JPG or PNG/);
    expect(validateFile({ ...img, size: 10 * 1024 * 1024 + 1 }, 'photos', 0)).toMatch(/larger than 10 MB/);
    expect(validateFile(img, 'photos', 10)).toMatch(/at most 10/);
  });
  it('other_files accepts any type', () => expect(validateFile({ name: 'a.pdf', type: 'application/pdf', size: 5 }, 'other_files', 0)).toBeNull());
});

describe('permissions', () => {
  it('SUPER_ADMIN sees all; airline users only their own', () => {
    expect(canViewAllClaims({ role: 'SUPER_ADMIN' })).toBe(true);
    expect(canViewAllClaims({ role: 'ADMIN', airlineId: 'a' })).toBe(false);
    expect(canAccessClaim({ role: 'ADMIN', airlineId: 'a' }, { airlineId: 'a' })).toBe(true);
    expect(canAccessClaim({ role: 'ADMIN', airlineId: 'a' }, { airlineId: 'b' })).toBe(false);
    expect(canAccessClaim({ role: 'SUPER_ADMIN' }, { airlineId: 'b' })).toBe(true);
    expect(canAccessClaim(null, { airlineId: 'b' })).toBe(false);
    expect(canAccessClaim({ role: 'ADMIN', airlineId: 'a' }, { airline: { id: 'a' } })).toBe(true);
    expect(canAccessClaim({ role: 'ADMIN', airlineId: 'a' }, { airline: { id: 'b' } })).toBe(false);
  });
});

describe('allowedStatusTransitions', () => {
  it('follows the swagger graph and stops at closed', () => {
    expect(allowedStatusTransitions('open')).toEqual(['inReview']);
    expect(allowedStatusTransitions('inReview')).toEqual(['awaitingYou', 'settled', 'closed']);
    expect(allowedStatusTransitions('awaitingYou')).toEqual(['inReview', 'settled', 'closed']);
    expect(allowedStatusTransitions('settled')).toEqual(['closed']);
    expect(allowedStatusTransitions('closed')).toEqual([]);
    expect(allowedStatusTransitions('nope')).toEqual([]);
  });
});

describe('formValuesDiffer', () => {
  it('ignores trim-only changes and notices real edits', () => {
    expect(formValuesDiffer({ email: ' a@b.co ' }, { email: 'a@b.co' })).toBe(false);
    expect(formValuesDiffer({ email: 'a@b.co', phone: '1' }, { email: 'a@b.co' })).toBe(true);
  });
});

describe('safeStorageFileName', () => {
  it('keeps a normal name and drops path traversal', () => {
    expect(safeStorageFileName('winglet.jpg')).toBe('winglet.jpg');
    expect(safeStorageFileName('../../secret')).toBe('secret');
    expect(safeStorageFileName('..')).toBe('file');
    expect(safeStorageFileName('a..b.png')).toBe('a.b.png');
  });
});

describe('internal status notes', () => {
  const events = [
    { id: '1', internal: false, note: 'Claim received' },
    { id: '2', internal: true, note: 'Adjuster suspects pre-existing damage' },
  ];

  it('airline users never get internal events; ARTS sees all', () => {
    expect(visibleEvents(events, { role: 'ADMIN', airlineId: 'a' }).map((e) => e.id)).toEqual(['1']);
    expect(visibleEvents(events, { role: 'VIEWER', airlineId: 'a' }).map((e) => e.id)).toEqual(['1']);
    expect(visibleEvents(events, null).map((e) => e.id)).toEqual(['1']);
    expect(visibleEvents(events, { role: 'SUPER_ADMIN' }).map((e) => e.id)).toEqual(['1', '2']);
  });

  it('only ARTS may change status', () => {
    expect(canChangeClaimStatus({ role: 'SUPER_ADMIN' })).toBe(true);
    expect(canChangeClaimStatus({ role: 'ADMIN', airlineId: 'a' })).toBe(false);
  });

  it('allowedTransitions follows the backend rules; unknown or closed has none', () => {
    expect(allowedTransitions('open')).toEqual(['inReview']);
    expect(allowedTransitions('inReview')).toEqual(['awaitingYou', 'settled', 'closed']);
    expect(allowedTransitions('awaitingYou')).toEqual(['inReview', 'settled', 'closed']);
    expect(allowedTransitions('settled')).toEqual(['closed']);
    expect(allowedTransitions('closed')).toEqual([]);
    expect(allowedTransitions('algo-raro')).toEqual([]);
  });

  it('a typed note is sent trimmed, with expectedStatus and no internal flag', () => {
    expect(buildStatusUpdate('open', 'inReview', '  check engine logs  ')).toEqual({
      ok: true, body: { status: 'inReview', expectedStatus: 'open', note: 'check engine logs' },
    });
  });

  it('without a note, note is null', () => {
    expect(buildStatusUpdate('open', 'inReview', '   ')).toEqual({ ok: true, body: { status: 'inReview', expectedStatus: 'open', note: null } });
  });

  it('rejects empty, unchanged, not-allowed status and an over-long note', () => {
    expect(INTERNAL_NOTE_MAX).toBe(2000); // backend maxLength
    expect(buildStatusUpdate('open', '', 'x')).toEqual({ ok: false, error: 'Select a status' });
    expect(buildStatusUpdate('open', 'open', 'x').ok).toBe(false);
    expect(buildStatusUpdate('open', 'closed', 'x')).toEqual({ ok: false, error: 'This status change is not allowed' });
    expect(buildStatusUpdate('inReview', 'closed', 'x'.repeat(INTERNAL_NOTE_MAX + 1)).ok).toBe(false);
    expect(buildStatusUpdate('inReview', 'closed', 'x'.repeat(INTERNAL_NOTE_MAX)).ok).toBe(true);
  });

  it('rejects a transition the backend does not allow', () => {
    expect(buildStatusUpdate('open', 'closed', '')).toEqual({ ok: false, error: 'This status change is not allowed' });
  });
});

describe('buildHistory', () => {
  it('orders newest first and derives the previous status', () => {
    const h = buildHistory([
      { id: 'c', status: 'closed', createdAt: '2026-12-03T00:00:00Z' },
      { id: 'a', status: 'open', createdAt: '2026-12-01T00:00:00Z' },
      { id: 'b', status: 'inReview', createdAt: '2026-12-02T00:00:00Z' },
    ]);
    expect(h.map((e) => [e.id, e.from])).toEqual([['c', 'inReview'], ['b', 'open'], ['a', null]]);
  });
  it('has no from when status did not change', () => {
    const h = buildHistory([
      { id: 'a', status: 'open', createdAt: '2026-12-01T00:00:00Z' },
      { id: 'b', status: 'open', createdAt: '2026-12-02T00:00:00Z' },
    ]);
    expect(h[0].from).toBeNull();
  });
});

describe('claim messages', () => {
  it('trims the text', () => {
    expect(buildMessagePayload('  Hello  ')).toEqual({ ok: true, body: 'Hello' });
  });

  it.each(['', '   \n\t '])('rejects empty text %j', (text) => {
    expect(buildMessagePayload(text)).toEqual({ ok: false, error: 'Write a message first.' });
  });

  it('accepts exactly the maximum (after trimming) and rejects one more', () => {
    expect(buildMessagePayload(` ${'a'.repeat(MESSAGE_MAX_LENGTH)} `).ok).toBe(true);
    expect(buildMessagePayload('a'.repeat(MESSAGE_MAX_LENGTH + 1)).ok).toBe(false);
  });

  it('only users other than SUPER_ADMIN write messages', () => {
    expect(canSendClaimMessage('ADMIN')).toBe(true);
    expect(canSendClaimMessage('SUPER_ADMIN')).toBe(false);
    expect(canSendClaimMessage(undefined)).toBe(false);
  });
});

describe('message delivery status (C2-E3.2)', () => {
  it.each([
    ['failed', 1, true],
    ['failed', 3, false],
    ['delivered', 1, false],
    ['sending', 1, false],
    ['sent', 1, false],
    ['queued', 1, false],
    [undefined, 1, false],
  ])('%s with %i attempts of 3 -> canRetry %s', (status, attempts, expected) => {
    expect(canRetryMessage({ status, attempts, maxAttempts: 3 })).toBe(expected);
  });

  it('assumes one attempt and the configured maximum when the server sends neither', () => {
    expect(canRetryMessage({ status: 'failed' })).toBe(true);
    expect(canRetryMessage({ status: 'failed', attempts: MESSAGE_MAX_ATTEMPTS })).toBe(false);
  });

  it('labels every status and keeps an unknown one readable', () => {
    expect(MESSAGE_STATUSES.map((s) => messageStatusInfo(s))).toEqual([
      { label: 'Sending', variant: 'gray' },
      { label: 'Sent', variant: 'blue' },
      { label: 'Delivered', variant: 'green' },
      { label: 'Failed', variant: 'red' },
    ]);
    expect(messageStatusInfo('spam_complaint')).toEqual({ label: humanizeKey('spam_complaint'), variant: 'gray' });
  });

  it('is pending only while something is sending or sent', () => {
    expect(hasPendingMessages([{ status: 'delivered' }, { status: 'sent' }])).toBe(true);
    expect(hasPendingMessages([{ status: 'sending' }])).toBe(true);
    expect(hasPendingMessages([{ status: 'delivered' }, { status: 'failed' }, {}])).toBe(false);
  });
});

import { canRetryMessage, hasPendingMessages, humanizeKey, MESSAGE_STATUSES, messageStatusInfo } from './claims.logic';
import { MESSAGE_MAX_ATTEMPTS } from './claims.config';
