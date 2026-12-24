'use client';

import { useEffect, useState } from 'react';
import { notFound, useParams } from 'next/navigation';
import Link from 'next/link';
import { AlertCircle, ArrowLeft, Loader2 } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { ClaimHistory } from '@/components/claims/ClaimHistory';
import { claimsService, type Claim } from '@/lib/claims';
import { authService } from '@/lib/auth';
import { buildHistory, canChangeClaimStatus, claimFormRows, statusLabel, visibleEvents, type StatusUpdateBody } from '@/lib/claims.logic';
import { CLAIM_DETAIL_FIELDS, CLAIM_TYPES } from '@/lib/claims.config';
import { ClaimAttachments } from '@/components/claims/ClaimAttachments';
import { ClaimStatusChange } from '@/components/claims/ClaimStatusChange';

const SHOWN_ELSEWHERE = ['time', 'date', 'airline', 'type'];

const show = (v: string | boolean | null | undefined) => (typeof v === 'boolean' ? (v ? 'Yes' : 'No') : v);

export default function ClaimDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [claim, setClaim] = useState<Claim | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [user, setUser] = useState<ReturnType<typeof authService.getUser>>(null);
  const [refreshWarning, setRefreshWarning] = useState(false);

  // Status + internal note in one PATCH. Throws on failure so ClaimStatusChange keeps the modal and the note.
  const submitStatus = async (body: StatusUpdateBody) => {
    const saved = await claimsService.updateStatus(id, body);
    // Update badge/select right away; the GET below fills in the History (quietly, no full-page spinner).
    setClaim((c) => (c ? { ...c, status: saved ?? body.status } : c));
    try {
      const fresh = await claimsService.getById(id);
      if (fresh) setClaim(fresh);
      setRefreshWarning(false);
    } catch {
      setRefreshWarning(true);
    }
  };

  // 409: reload the claim (real status + History). If that fails, use the status the backend reported, if any.
  const reloadAfterConflict = async (status: string | null) => {
    const fresh = await claimsService.getById(id).catch(() => null);
    if (fresh) setClaim(fresh);
    else if (status) setClaim((c) => (c ? { ...c, status } : c));
  };

  useEffect(() => {
    claimsService
      .getById(id)
      .then((c) => {
        setUser(authService.getUser());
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

  // GET returned 404/403: real 404 page (not-found.tsx next to this page).
  if (!error && !claim) notFound();

  if (error || !claim) {
    return (
      <div className="space-y-4">
        {back}
        <Card className="border-red-200 bg-red-50">
          <CardContent className="p-6">
            <p className="text-red-800">{error}</p>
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
    // Every field the client sent; those already shown above (airline, date, time, type) are skipped.
    ...claimFormRows(claim.form, CLAIM_DETAIL_FIELDS, SHOWN_ELSEWHERE).map((r) => ({ label: r.label, value: show(r.value) })),
  ].filter((r) => r.value !== null && r.value !== undefined && r.value !== '');

  // Internal notes are for ARTS only; the backend also strips them for airline users.
  const events = buildHistory(visibleEvents(claim.events, user));

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div>
        {back}
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-2xl font-bold text-gray-900 font-mono">{claim.number}</h2>
          <Badge variant={st.variant}>{st.label}</Badge>
          <Badge variant="gray">{CLAIM_TYPES.find((t) => t.id === claim.type)?.label ?? claim.type}</Badge>
        </div>
        {/* ARTS only (SUPER_ADMIN). The backend enforces the permission too. */}
        {canChangeClaimStatus(user) && (
          <ClaimStatusChange
            claimNumber={claim.number}
            currentStatus={claim.status}
            submit={submitStatus}
            onConflict={reloadAfterConflict}
          />
        )}
        {refreshWarning && (
          <div role="alert" className="mt-3 flex items-start space-x-2 bg-yellow-50 border border-yellow-200 text-yellow-800 px-4 py-3 rounded text-sm">
            <AlertCircle className="w-4 h-4 mt-0.5 flex-shrink-0" />
            <span className="flex-1">The status was changed, but we couldn&apos;t refresh the History. Reload to see the latest data.</span>
            <button onClick={() => window.location.reload()} className="font-medium underline">Reload</button>
          </div>
        )}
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

      <ClaimAttachments attachments={claim.attachments} getUrl={(attachmentId) => claimsService.getAttachmentUrl(claim.id, attachmentId)} />

      <ClaimHistory events={events} />

      <Link href="/dashboard/claims"><Button variant="secondary">Back to Claims</Button></Link>

    </div>
  );
}
