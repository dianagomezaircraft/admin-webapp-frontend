import { describe, expect, it } from 'vitest';
import { claimFormRows, humanizeKey } from './claims.logic';

describe('humanizeKey', () => {
  it.each([
    ['thirdPartyFoo', 'Third party foo'],
    ['other_files', 'Other files'],
    ['x', 'X'],
  ])('%s -> %s', (key, label) => expect(humanizeKey(key)).toBe(label));
});

describe('claimFormRows', () => {
  const known = [{ key: 'email', label: 'Email' }, { key: 'phone', label: 'Phone' }];

  it('shows known fields first in config order, then every extra field the client sent', () => {
    const form = { zeta: 'z', phone: '1', time: '10:00', email: 'a@b', empty: '', nil: null };
    expect(claimFormRows(form, known, ['time'])).toEqual([
      { label: 'Email', value: 'a@b' },
      { label: 'Phone', value: '1' },
      { label: 'Zeta', value: 'z' },
    ]);
  });

  it('keeps false booleans', () =>
    expect(claimFormRows({ legalAction: false }, [])).toEqual([{ label: 'Legal action', value: false }]));

  it('handles a missing form', () => expect(claimFormRows(null, known)).toEqual([]));
});
