'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Card, CardContent } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Input } from '@/components/ui/Input';
import { Plus, Search, Loader2 } from 'lucide-react';
import { claimsService, type Claim } from '@/lib/claims';
import { airlinesService, type Airline } from '@/lib/airlines';
import { authService } from '@/lib/auth';
import { canViewAllClaims } from '@/lib/claims.logic';
import { CLAIM_LIST_COLUMNS, CLAIM_SEARCH_KEYS, CLAIM_STATUSES, CLAIM_TYPES } from '@/lib/claims.config';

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

export default function ClaimsPage() {
  const router = useRouter();
  const [claims, setClaims] = useState<Claim[]>([]);
  const [airlines, setAirlines] = useState<Airline[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [canViewAll, setCanViewAll] = useState(false);

  const [searchTerm, setSearchTerm] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [airlineFilter, setAirlineFilter] = useState('');

  useEffect(() => {
    const viewAll = canViewAllClaims(authService.getUser());
    setCanViewAll(viewAll);
    loadData(viewAll);
  }, []);

  const loadData = async (viewAll = canViewAll) => {
    try {
      setLoading(true);
      setError(null);
      const [claimsData, airlinesData] = await Promise.all([
        claimsService.getAll(),
        viewAll ? airlinesService.getAll() : Promise.resolve([] as Airline[]),
      ]);
      setClaims(claimsData);
      setAirlines(airlinesData);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load claims');
      console.error('Error loading claims:', err);
    } finally {
      setLoading(false);
    }
  };

  const term = searchTerm.toLowerCase();
  const filtered = claims.filter(
    (c) =>
      (!term || CLAIM_SEARCH_KEYS.some((k) => getPath(c, k).toLowerCase().includes(term))) &&
      (!typeFilter || c.type === typeFilter) &&
      (!statusFilter || c.status === statusFilter) &&
      (!airlineFilter || c.airline?.id === airlineFilter),
  );
  const hasFilters = !!(searchTerm || typeFilter || statusFilter || airlineFilter);

  const renderCell = (c: Claim, col: (typeof CLAIM_LIST_COLUMNS)[number]) => {
    switch (col.kind) {
      case 'type':
        return CLAIM_TYPES.find((t) => t.id === c.type)?.label ?? c.type;
      case 'airline':
        return c.airline ? `${c.airline.name} (${c.airline.code})` : '—';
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

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <div className="text-center">
          <Loader2 className="w-8 h-8 animate-spin text-blue-600 mx-auto mb-4" />
          <p className="text-gray-600">Loading claims...</p>
        </div>
      </div>
    );
  }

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

  if (error) {
    return (
      <div className="space-y-6">
        {header}
        <Card className="border-red-200 bg-red-50">
          <CardContent className="p-6">
            <p className="text-red-800 mb-4">{error}</p>
            <Button onClick={() => loadData()} variant="secondary">Try Again</Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {header}

      <Card>
        <CardContent className="p-4">
          <div className="flex flex-col sm:flex-row gap-4">
            <div className="flex-1 relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400" />
              <Input
                placeholder="Search by claim number, reporter or registration..."
                className="pl-10"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
              />
            </div>
            <select className={selectClass} value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}>
              <option value="">All Types</option>
              {CLAIM_TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
            </select>
            <select className={selectClass} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="">All Statuses</option>
              {CLAIM_STATUSES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
            </select>
            {canViewAll && (
              <select className={selectClass} value={airlineFilter} onChange={(e) => setAirlineFilter(e.target.value)}>
                <option value="">All Airlines</option>
                {airlines.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            )}
          </div>
        </CardContent>
      </Card>

      <Card>
        <div className="overflow-x-auto">
          {filtered.length === 0 ? (
            <div className="p-12 text-center">
              <p className="text-gray-600 mb-4">{hasFilters ? 'No claims found matching your filters' : 'No claims found'}</p>
              {!hasFilters && (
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
                  {CLAIM_LIST_COLUMNS.map((col) => (
                    <th key={col.key} className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                      {col.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="bg-white divide-y divide-gray-200">
                {filtered.map((c) => (
                  <tr key={c.id} className="hover:bg-gray-50 cursor-pointer" onClick={() => router.push(`/dashboard/claims/${c.id}`)}>
                    {CLAIM_LIST_COLUMNS.map((col) => (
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

      {filtered.length > 0 && (
        <div className="text-sm text-gray-600">Showing {filtered.length} of {claims.length} claims</div>
      )}
    </div>
  );
}
