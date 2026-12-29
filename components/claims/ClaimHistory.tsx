'use client';

import { useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import type { ClaimEvent } from '@/lib/claims';
import { groupByDay, statusLabel, type StatusVariant } from '@/lib/claims.logic';

const LIMIT = 5;
const DOT: Record<StatusVariant, string> = {
  blue: 'bg-blue-500', yellow: 'bg-yellow-500', red: 'bg-red-500', green: 'bg-green-500', gray: 'bg-gray-400',
};
const time = (iso: string) => new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });

type HistoryEvent = ClaimEvent & { from: string | null };

/** `events` must already be filtered by role and ordered newest first (see buildHistory). `now` is only for tests. */
export function ClaimHistory({ events, now }: { events: HistoryEvent[]; now?: Date }) {
  const [showAll, setShowAll] = useState(false);
  const visible = showAll ? events : events.slice(0, LIMIT);
  const currentId = events.find((e) => e.status)?.id; // newest event that carries a status
  const base = (e: HistoryEvent) => (e.status ? statusLabel(e.status) : null);

  return (
    <Card>
      <CardHeader><CardTitle>History</CardTitle></CardHeader>
      <CardContent>
        {events.length === 0 && <p className="text-sm text-gray-600">No history yet</p>}
        <div className="space-y-5">
          {groupByDay(visible, now).map((g) => (
            <section key={g.key}>
              <h4 className="text-xs font-semibold uppercase tracking-wide text-gray-500 mb-3">{g.label}</h4>
              <ol className="relative ml-1.5 border-l-2 border-gray-200 space-y-4">
                {g.items.map((e) => {
                  const st = base(e);
                  const who = e.actor ? [e.actor.firstName, e.actor.lastName].filter(Boolean).join(' ') || e.actor.email : null;
                  return (
                    <li key={e.id} className="relative pl-5 text-sm">
                      <span aria-hidden className={`absolute -left-[7px] top-1.5 h-3 w-3 rounded-full ring-2 ring-white ${DOT[st?.variant ?? 'gray']}`} />
                      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                        <div className="flex flex-wrap items-center gap-2 min-w-0">
                          {st && e.from ? (
                            <>
                              <span className="text-gray-500">{statusLabel(e.from).label}</span>
                              <ArrowRight aria-label="changed to" className="w-3.5 h-3.5 text-gray-400" />
                              <Badge variant={st.variant}>{st.label}</Badge>
                            </>
                          ) : st ? (
                            <>
                              <Badge variant={st.variant}>{st.label}</Badge>
                              {e.title && e.title !== st.label && <span className="text-gray-700">{e.title}</span>}
                            </>
                          ) : (
                            <span className="text-gray-700">{e.title}</span>
                          )}
                          {e.id === currentId && <span className="text-xs font-medium text-gray-600 border border-gray-300 rounded px-1.5 py-0.5">Current status</span>}
                        </div>
                        <time dateTime={e.createdAt} className="text-xs text-gray-500 whitespace-nowrap">{time(e.createdAt)}</time>
                      </div>
                      {(who || e.note || e.internal || e.assignedAgent) && (
                        <div className="mt-1 space-y-0.5 text-xs text-gray-500">
                          {(e.internal || !!e.note) && <Badge variant="yellow">Internal</Badge>}
                          {e.assignedAgent && <p className="text-gray-700">Assigned to {e.assignedAgent.name}</p>}
                          {who && <p>By {who}</p>}
                          {e.note && <p className="text-gray-600 whitespace-pre-wrap break-words">{e.note}</p>}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ol>
            </section>
          ))}
        </div>
        {events.length > LIMIT && (
          <button type="button" aria-expanded={showAll} onClick={() => setShowAll((v) => !v)} className="mt-4 text-sm font-medium text-blue-600 hover:underline">
            {showAll ? 'Show less' : `Show all (${events.length})`}
          </button>
        )}
      </CardContent>
    </Card>
  );
}
