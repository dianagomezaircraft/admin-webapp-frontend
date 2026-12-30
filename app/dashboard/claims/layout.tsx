'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { authService } from '@/lib/auth';
import { canAccessClaims } from '@/lib/claimsAccess';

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

  return children;
}
