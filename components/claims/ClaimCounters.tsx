'use client';

import { useEffect, useState } from 'react';
import { AlertCircle } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { CLAIM_STATUSES } from '@/lib/claims.config';
import type { ClaimCountParams } from '@/lib/claims.logic';

type Counts = Record<string, number>;

/**
 * Claims per status, for ARTS only (the page decides who sees it). It loads on its own so a failure never blocks the
 * list. `load` must be a stable function.
 */
export function ClaimCounters({ params, load }: { params: ClaimCountParams; load: (params: ClaimCountParams, signal: AbortSignal) => Promise<Counts> }) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ key: string; counts?: Counts } | null>(null);

  // Compared by value: changing page or status filter must not ask for the same totals again.
  const query = JSON.stringify(params);
  const key = `${query}#${attempt}`;

  useEffect(() => {
    const ctrl = new AbortController();
    load(JSON.parse(query), ctrl.signal)
      .then((counts) => { if (!ctrl.signal.aborted) setResult({ key, counts }); })
      .catch((err: unknown) => {
        if (ctrl.signal.aborted) return;
        console.error('Error loading claim counts:', err);
        setResult({ key });
      });
    return () => ctrl.abort();
  }, [key, query, load]);

  // Totals of other filters are never shown: they would not match the list.
  const current = result?.key === key ? result : null;

  if (current && !current.counts) {
    return (
      <div role="alert" className="flex items-center gap-2 bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded text-sm">
        <AlertCircle className="w-4 h-4 flex-shrink-0" />
        <span className="flex-1">We couldn&apos;t load the claim counts.</span>
        <button type="button" onClick={() => setAttempt((n) => n + 1)} className="font-medium underline">Try again</button>
      </div>
    );
  }

  return (
    <ul aria-label="Claims by status" aria-busy={!current} className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
      {CLAIM_STATUSES.map((s) => (
        <li key={s.id}>
          <Card className="p-4">
            <Badge variant={s.variant}>{s.label}</Badge>
            <p className="mt-2 text-2xl font-bold text-gray-900">
              {current?.counts ? current.counts[s.id] ?? 0 : <span className="text-gray-300" aria-label="Loading">–</span>}
            </p>
          </Card>
        </li>
      ))}
    </ul>
  );
}
