'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft, Loader2, Paperclip } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { claimsService, type Claim } from '@/lib/claims';
import { authService } from '@/lib/auth';
import { canViewAllClaims } from '@/lib/claims.logic';
import { CLAIM_DETAIL_FIELDS, CLAIM_STATUSES, CLAIM_TYPES } from '@/lib/claims.config';

const statusLabel = (id: string) =>
  CLAIM_STATUSES.find((s) => s.id === id) ?? { label: id.replace(/([A-Z])/g, ' $1').replace(/^./, (x) => x.toUpperCase()), variant: 'gray' as const };

const show = (v: string | boolean | null | undefined) => (typeof v === 'boolean' ? (v ? 'Yes' : 'No') : v);

export default function ClaimDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [claim, setClaim] = useState<Claim | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [canViewAll, setCanViewAll] = useState(false);

  useEffect(() => {
    claimsService
      .getById(id)
      .then((c) => {
        setCanViewAll(canViewAllClaims(authService.getUser()));
        setClaim(c);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load claim'))
      .finally(() => setLoading(false));
  }, [id]);

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <Loader2 className="w-8 h-8 animate-spin text-blue-600" />
      </div>
    );
  }

  const back = (
    <Link href="/dashboard/claims" className="inline-flex items-center text-sm text-gray-600 hover:text-gray-900 mb-4">
      <ArrowLeft className="w-4 h-4 mr-1" /> Back to Claims
    </Link>
  );

  if (error || !claim) {
    return (
      <div className="space-y-4">
        {back}
        <Card className="border-red-200 bg-red-50">
          <CardContent className="p-6">
            <p className="text-red-800">{error ?? 'Claim not found'}</p>
          </CardContent>
        </Card>
      </div>
    );
  }

  const st = statusLabel(claim.status);
  const time = typeof claim.form?.time === 'string' ? claim.form.time : '';
  const rows = [
    { label: 'Airline / Operator', value: claim.airline ? `${claim.airline.name} (${claim.airline.code})` : null },
    {
      label: 'Date and time of incident',
      value: claim.lossDate ? `${new Date(claim.lossDate).toLocaleDateString(undefined, { timeZone: 'UTC' })}${time ? ' ' + time : ''}` : null,
    },
    ...CLAIM_DETAIL_FIELDS.map((f) => ({ label: f.label, value: show(claim.form?.[f.key]) })),
  ].filter((r) => r.value !== null && r.value !== undefined && r.value !== '');

  // Internal notes are for ARTS only; the backend should also filter them for airline users.
  const events = claim.events.filter((e) => canViewAll || !e.internal);

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div>
        {back}
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-2xl font-bold text-gray-900 font-mono">{claim.number}</h2>
          <Badge variant={st.variant}>{st.label}</Badge>
          <Badge variant="gray">{CLAIM_TYPES.find((t) => t.id === claim.type)?.label ?? claim.type}</Badge>
        </div>
        <p className="text-gray-600 mt-1">Submitted {new Date(claim.createdAt).toLocaleString()} by {claim.reporterName}</p>
      </div>

      <Card>
        <CardHeader><CardTitle>Details</CardTitle></CardHeader>
        <CardContent>
          <dl className="grid sm:grid-cols-2 gap-x-6 gap-y-3 text-sm">
            {rows.map((r) => (
              <div key={r.label}>
                <dt className="text-gray-500">{r.label}</dt>
                <dd className="text-gray-900 break-words whitespace-pre-wrap">{r.value}</dd>
              </div>
            ))}
          </dl>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Attachments</CardTitle></CardHeader>
        <CardContent>
          {claim.attachments.length === 0 ? (
            <p className="text-sm text-gray-600">No attachments</p>
          ) : (
            <ul className="space-y-2">
              {claim.attachments.map((a) => (
                <li key={a.id} className="flex items-center gap-2 text-sm">
                  <Paperclip className="w-4 h-4 text-gray-400" />
                  <a href={a.url} target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:underline">{a.name}</a>
                  <span className="text-gray-500">{a.sizeLabel}</span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>History</CardTitle></CardHeader>
        <CardContent>
          <ol className="space-y-4">
            {events.map((e) => {
              const es = statusLabel(e.status);
              return (
                <li key={e.id} className="text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={es.variant}>{e.title || es.label}</Badge>
                    {e.internal && <Badge variant="yellow">Internal</Badge>}
                    <span className="text-gray-500">{new Date(e.createdAt).toLocaleString()}</span>
                  </div>
                  {e.note && <p className="mt-1 text-gray-700">{e.note}</p>}
                </li>
              );
            })}
          </ol>
        </CardContent>
      </Card>

      <Link href="/dashboard/claims"><Button variant="secondary">Back to Claims</Button></Link>
    </div>
  );
}
