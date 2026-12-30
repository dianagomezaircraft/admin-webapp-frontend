import { describe, expect, it } from 'vitest';
import { canAccessClaims } from './claimsAccess';

describe('canAccessClaims', () => {
  it('allows ARTS', () => expect(canAccessClaims('SUPER_ADMIN')).toBe(true));
  it.each(['EDITOR', 'VIEWER', '', undefined, null])('denies %s', (r) => expect(canAccessClaims(r)).toBe(false));
});
