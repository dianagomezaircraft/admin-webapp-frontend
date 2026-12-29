import { isMockApi } from '@/lib/auth';

/** Visible in dummy-data mode only, so nobody mistakes the data (or screenshots) for real claims. */
export function MockModeBanner() {
  if (!isMockApi()) return null;
  return (
    <div role="status" className="bg-amber-100 border-b border-amber-300 text-amber-900 text-sm px-4 py-2 text-center">
      <strong>Dummy data mode</strong>: the backend is simulated (NEXT_PUBLIC_USE_MOCK_API). Any email and password log in as ARTS (SUPER_ADMIN).
    </div>
  );
}
