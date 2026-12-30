// ARTS staff = SUPER_ADMIN (same convention as the rest of the portal).
export const canAccessClaims = (role?: string | null): boolean => role === 'SUPER_ADMIN';
