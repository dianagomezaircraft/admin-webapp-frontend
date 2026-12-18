'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { authService } from '@/lib/auth';
import { canAccessClaims } from '@/lib/claimsAccess';
import { CLAIMS_MOCK } from '@/lib/claims.mock';

// Guards every route under /dashboard/claims (list, new, detail and any future child).
// Children are not mounted until the role check passes, so nothing is fetched or shown to other roles.
// Sessionless users are sent to login by the parent dashboard layout.
export default function ClaimsLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [allowed, setAllowed] = useState(false);

  useEffect(() => {
    if (canAccessClaims(authService.getUser()?.role)) setAllowed(true);
    else if (authService.isAuthenticated()) router.replace('/dashboard');
  }, [router]);

  if (!allowed) return null;

  return (
    <>
      {CLAIMS_MOCK && (
        <p role="status" className="mb-4 rounded border border-yellow-300 bg-yellow-50 px-4 py-2 text-sm text-yellow-800">
          Demo data: these claims are not real and nothing is sent to the server.
        </p>
      )}
      {children}
    </>
  );
}
