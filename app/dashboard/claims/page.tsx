'use client';

import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Card, CardContent } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Input } from '@/components/ui/Input';
import { Plus, Search, Loader2 } from 'lucide-react';
import { ClaimCounters } from '@/components/claims/ClaimCounters';
import { claimsService, type Agent, type Claim } from '@/lib/claims';
import { airlinesService, type Airline } from '@/lib/airlines';
import { authService } from '@/lib/auth';
import {
  AgentFilterError,
  UNASSIGNED,
  agentOptions,
  canViewAllClaims,
  debounce,
  hasClaimFilters,
  normalizeClaimId,
  parseClaimFilters,
  serializeClaimFilters,
  toApiParams,
  toCountParams,
  type ClaimFilters,
  type ListClaimsResponse,
} from '@/lib/claims.logic';
import { CLAIM_LIST_COLUMNS, CLAIM_STATUSES, CLAIM_TYPES } from '@/lib/claims.config';

const getPath = (claim: Claim, path: string): string => {
  const v = path.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], claim);
  return v == null ? '' : String(v);
};

// lossDate is a date-only value stored at 00:00Z: format in UTC so it never shifts a day.
const formatDate = (iso: string | null | undefined, utc = false) => {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString(undefined, utc ? { timeZone: 'UTC' } : undefined);
};

const selectClass = 'px-4 py-2 border border-gray-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-500';

const SEARCH_DEBOUNCE_MS = 300;

type ListResult = { key: string; data?: ListClaimsResponse<Claim>; error?: string; agentFilterFailed?: boolean };

const Spinner = ({ label }: { label: string }) => (
  <div className="flex items-center justify-center min-h-[300px]">
    <div className="text-center">
      <Loader2 className="w-8 h-8 animate-spin text-blue-600 mx-auto mb-4" />
      <p className="text-gray-600">{label}</p>
    </div>
  </div>
);

export default function ClaimsPage() {
  // useSearchParams needs a Suspense boundary or `next build` fails on prerender.
  return (
    <Suspense fallback={<Spinner label="Loading claims..." />}>
      <ClaimsList />
    </Suspense>
  );
}

function ClaimsList() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const filters = useMemo(() => parseClaimFilters(searchParams), [searchParams]);

  const [viewAll, setViewAll] = useState<boolean | null>(null);
  const [airlines, setAirlines] = useState<Airline[] | null>(null);
  const [airlinesAttempt, setAirlinesAttempt] = useState(0);
  const [airlinesError, setAirlinesError] = useState<{ attempt: number; message: string } | null>(null);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [agentsFailed, setAgentsFailed] = useState(false);
  const [claimsAttempt, setClaimsAttempt] = useState(0);
  const [result, setResult] = useState<ListResult | null>(null);

  // Search box: local text, debounced into the URL; re-synced when the URL changes (back, Clear filters).
  const [qInput, setQInput] = useState(filters.q ?? '');
  const [prevQ, setPrevQ] = useState(filters.q);
  if (filters.q !== prevQ) {
    setPrevQ(filters.q);
    // Keep what the user is typing (spaces, lower case) when the URL only holds its normalized form.
    if (normalizeClaimId(qInput) !== (filters.q ?? '')) setQInput(filters.q ?? '');
  }

  const navigate = (next: ClaimFilters, mode: 'push' | 'replace' = 'push') => {
    const qs = serializeClaimFilters(next).toString();
    router[mode](qs ? `${pathname}?${qs}` : pathname);
  };
  const setFilter = (patch: Partial<ClaimFilters>) => navigate({ ...filters, ...patch, page: 1 });

  useEffect(() => {
    const t = setTimeout(() => setViewAll(canViewAllClaims(authService.getUser())), 0);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    if (!viewAll) return;
    let cancelled = false;
    airlinesService
      .getAll()
      .then((list) => !cancelled && setAirlines(list))
      .catch((err: unknown) => {
        console.error('Error loading airlines:', err);
        if (!cancelled) setAirlinesError({ attempt: airlinesAttempt, message: err instanceof Error ? err.message : 'Failed to load airlines' });
      });
    return () => { cancelled = true; };
  }, [viewAll, airlinesAttempt]);

  useEffect(() => {
    if (!viewAll) return;
    let cancelled = false;
    claimsService.listAllAgents()
      .then((list) => !cancelled && setAgents(list))
      .catch((err: unknown) => {
        console.error('Error loading agents:', err);
        if (!cancelled) setAgentsFailed(true); // the list and the other filters keep working
      });
    return () => { cancelled = true; };
  }, [viewAll]);

  // The airline filter only applies to SUPER_ADMIN (the backend ignores airlineId otherwise).
  const airlineCode = viewAll ? filters.airline : undefined;
  const agentFilter = viewAll ? filters.agent : undefined; // ARTS only too
  const waitingForAirlines = !!airlineCode && !airlines;
  const failedAirlines = waitingForAirlines && airlinesError?.attempt === airlinesAttempt;
  const airlineFound = !airlineCode || !!airlines?.some((a) => a.code.toLowerCase() === airlineCode.toLowerCase());

  const params = useMemo(
    () => toApiParams({ ...filters, airline: airlineCode, agent: agentFilter }, airlineCode ? (airlines ?? []) : []),
    [filters, airlineCode, agentFilter, airlines],
  );
  const requestKey = `${JSON.stringify(params)}#${claimsAttempt}`;
  const blocked = viewAll === null || waitingForAirlines;

  useEffect(() => {
    if (blocked) return;
    const ctrl = new AbortController();
    claimsService
      .list(params, ctrl.signal)
      .then((data) => {
        if (ctrl.signal.aborted) return; // stale response
        if (data.totalPages > 0 && params.page > data.totalPages) {
          navigate({ ...filters, page: data.totalPages }, 'replace');
          return; // keep the spinner until the redirected request answers
        }
        setResult({ key: requestKey, data });
      })
      .catch((err: unknown) => {
        if (ctrl.signal.aborted) return;
        console.error('Error loading claims:', err);
        setResult({ key: requestKey, error: err instanceof Error ? err.message : 'Failed to load claims', agentFilterFailed: err instanceof AgentFilterError });
      });
    return () => ctrl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- navigate/filters only matter through `params`/`requestKey`
  }, [blocked, requestKey]);

  // Debounced: only the last keystroke within SEARCH_DEBOUNCE_MS reaches the URL (and so the backend).
  const searchRef = useRef<(q: string) => void>(() => {});
  useEffect(() => {
    searchRef.current = (q) => navigate({ ...filters, q: q || undefined, page: 1 }, 'replace');
  });
  const debouncedSearch = useMemo(() => debounce((v: string) => searchRef.current(normalizeClaimId(v)), SEARCH_DEBOUNCE_MS), []);
  useEffect(() => debouncedSearch.cancel, [debouncedSearch]);

  const current = result?.key === requestKey ? result : null;
  const data = current?.data;
  const error = failedAirlines ? airlinesError?.message : current?.error;
  const loading = !error && !data;
  const hasFilters = hasClaimFilters({ ...filters, agent: agentFilter }, !!(airlineCode && airlineFound));

  const retry = () => (failedAirlines ? setAirlinesAttempt((n) => n + 1) : setClaimsAttempt((n) => n + 1));
  const clearFilters = () => {
    debouncedSearch.cancel();
    setQInput('');
    navigate({ page: 1 });
  };

  const agentChoices = agentOptions(agents);
  const columns = CLAIM_LIST_COLUMNS.filter((col) => col.kind !== 'agent' || viewAll);

  const renderCell = (c: Claim, col: (typeof CLAIM_LIST_COLUMNS)[number]) => {
    switch (col.kind) {
      case 'type':
        return CLAIM_TYPES.find((t) => t.id === c.type)?.label ?? c.type;
      case 'airline':
        return c.airline ? `${c.airline.name} (${c.airline.code})` : '—';
      case 'agent':
        if (c.assignedTo === undefined) return '—'; // the backend did not say
        return c.assignedTo ? c.assignedTo.name || c.assignedTo.email || '—' : <span className="text-gray-500">Unassigned</span>;
      case 'lossDate': {
        const time = typeof c.form?.time === 'string' ? c.form.time : '';
        return `${formatDate(c.lossDate, true)}${time ? ' ' + time : ''}`;
      }
      case 'date':
        return formatDate(getPath(c, col.key));
      case 'status': {
        const s = CLAIM_STATUSES.find((x) => x.id === c.status);
        return <Badge variant={s?.variant ?? 'gray'}>{s?.label ?? c.status.replace(/([A-Z])/g, ' $1').replace(/^./, (x) => x.toUpperCase())}</Badge>;
      }
      default:
        return col.key === 'number' ? (
          <Link href={`/dashboard/claims/${c.id}`} className="text-blue-600 hover:underline">{c.number}</Link>
        ) : (
          getPath(c, col.key) || '—'
        );
    }
  };

  const header = (
    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
      <div>
        <h2 className="text-2xl font-bold text-gray-900">Claims</h2>
        <p className="text-gray-600 mt-1">Report and review claims</p>
      </div>
      <Link href="/dashboard/claims/new">
        <Button>
          <Plus className="w-4 h-4 mr-2" />
          New claim
        </Button>
      </Link>
    </div>
  );

  const claims = data?.data ?? [];

  return (
    <div className="space-y-6">
      {header}

      <Card>
        <CardContent className="p-4 space-y-3">
          <div className="flex flex-col sm:flex-row sm:flex-wrap gap-4">
            <div className="flex-1 relative sm:min-w-60">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400" />
              <Input
                placeholder="Search by claim number, registration, reporter or location..."
                className="pl-10"
                value={qInput}
                onChange={(e) => { setQInput(e.target.value); debouncedSearch(e.target.value); }}
              />
            </div>
            <select className={selectClass} value={filters.type ?? ''} onChange={(e) => setFilter({ type: CLAIM_TYPES.find((t) => t.id === e.target.value)?.id })}>
              <option value="">All Types</option>
              {CLAIM_TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
            </select>
            <select className={selectClass} value={filters.status ?? ''} onChange={(e) => setFilter({ status: e.target.value || undefined })}>
              <option value="">All Statuses</option>
              {CLAIM_STATUSES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
            </select>
            {viewAll && (
              <select
                className={selectClass}
                value={airlineFound ? (airlines?.find((a) => a.code.toLowerCase() === airlineCode?.toLowerCase())?.code ?? '') : ''}
                onChange={(e) => setFilter({ airline: e.target.value || undefined })}
              >
                <option value="">All Airlines</option>
                {(airlines ?? []).map((a) => <option key={a.id} value={a.code}>{a.name}</option>)}
              </select>
            )}
            {viewAll && (
              <select aria-label="Assigned agent" className={`${selectClass} sm:max-w-60`} value={agentFilter ?? ''} onChange={(e) => setFilter({ agent: e.target.value || undefined })}>
                <option value="">All Agents</option>
                <option value={UNASSIGNED}>Unassigned</option>
                {agentChoices.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
                {/* The filter in the URL stays visible while the agents load, or if that agent is not in the list. */}
                {agentFilter && agentFilter !== UNASSIGNED && !agentChoices.some((a) => a.id === agentFilter) && <option value={agentFilter}>Selected agent</option>}
                {agentsFailed && <option disabled>Couldn&apos;t load agents</option>}
              </select>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-3 text-sm text-gray-500">
            <span>Date of incident:</span>
            <input
              type="date"
              value={filters.from ?? ''}
              max={filters.to}
              aria-label="Incident date from"
              className={selectClass}
              onChange={(e) => setFilter({ from: e.target.value || undefined })}
            />
            <input
              type="date"
              value={filters.to ?? ''}
              min={filters.from}
              aria-label="Incident date to"
              className={selectClass}
              onChange={(e) => setFilter({ to: e.target.value || undefined })}
            />
          </div>
        </CardContent>
      </Card>

      {/* ARTS only: airline users neither see the counters nor request them. */}
      {viewAll && !blocked && !current?.agentFilterFailed && <ClaimCounters params={toCountParams(params)} load={claimsService.countsByStatus} />}

      {error ? (
        <Card className="border-red-200 bg-red-50">
          <CardContent className="p-6">
            <p className="text-red-800 mb-4">{error}</p>
            <Button onClick={retry} variant="secondary">Try again</Button>
          </CardContent>
        </Card>
      ) : loading ? (
        <Card><Spinner label="Loading claims..." /></Card>
      ) : (
        <Card>
          <div className="overflow-x-auto">
            {claims.length === 0 ? (
              <div className="p-12 text-center">
                <p className="text-gray-600 mb-4">{hasFilters ? 'No claims found matching your filters' : 'No claims found'}</p>
                {hasFilters ? (
                  <Button variant="secondary" onClick={clearFilters}>Clear filters</Button>
                ) : (
                  <Link href="/dashboard/claims/new">
                    <Button>
                      <Plus className="w-4 h-4 mr-2" />
                      Report Your First Claim
                    </Button>
                  </Link>
                )}
              </div>
            ) : (
              <table className="w-full">
                <thead className="bg-gray-50 border-b border-gray-200">
                  <tr>
                    {columns.map((col) => (
                      <th key={col.key} className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                        {col.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="bg-white divide-y divide-gray-200">
                  {claims.map((c) => (
                    <tr key={c.id} className="hover:bg-gray-50 cursor-pointer" onClick={() => router.push(`/dashboard/claims/${c.id}`)}>
                      {columns.map((col) => (
                        <td key={col.key} className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                          {renderCell(c, col)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </Card>
      )}

      {data && data.count > 0 && (
        <div className="flex items-center justify-between text-sm text-gray-600">
          <span>{data.count} claims — Page {data.page} of {data.totalPages}</span>
          <div className="flex gap-2">
            <Button variant="secondary" size="sm" disabled={data.page <= 1} onClick={() => navigate({ ...filters, page: data.page - 1 })}>Previous</Button>
            <Button variant="secondary" size="sm" disabled={data.page >= data.totalPages} onClick={() => navigate({ ...filters, page: data.page + 1 })}>Next</Button>
          </div>
        </div>
      )}
    </div>
  );
}
