'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft, Loader2, Lock, Paperclip } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Label } from '@/components/ui/Label';
import { Textarea } from '@/components/ui/Textarea';
import { claimsService, type Claim } from '@/lib/claims';
import { authService } from '@/lib/auth';
import { buildStatusUpdate, canChangeClaimStatus, INTERNAL_NOTE_MAX, visibleEvents } from '@/lib/claims.logic';
import { CLAIM_DETAIL_FIELDS, CLAIM_STATUSES, CLAIM_TYPES } from '@/lib/claims.config';

const statusLabel = (id: string) =>
  CLAIM_STATUSES.find((s) => s.id === id) ?? { label: id.replace(/([A-Z])/g, ' $1').replace(/^./, (x) => x.toUpperCase()), variant: 'gray' as const };

const show = (v: string | boolean | null | undefined) => (typeof v === 'boolean' ? (v ? 'Yes' : 'No') : v);

export default function ClaimDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [claim, setClaim] = useState<Claim | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [user, setUser] = useState<ReturnType<typeof authService.getUser>>(null);
  const [newStatus, setNewStatus] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [statusSaved, setStatusSaved] = useState(false);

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

  const saveStatus = async (e: FormEvent) => {
    e.preventDefault();
    if (!claim || saving) return;
    setStatusSaved(false);
    const update = buildStatusUpdate(claim.status, newStatus, note);
    if (!update.ok) {
      setStatusError(update.error);
      return;
    }
    setSaving(true);
    setStatusError(null);
    try {
      setClaim(await claimsService.updateStatus(claim.id, update.body));
      setNewStatus('');
      setNote('');
      setStatusSaved(true);
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Failed to update claim status');
    } finally {
      setSaving(false);
    }
  };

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

  // Internal notes are for ARTS only; the backend also strips them for airline users.
  const events = visibleEvents(claim.events, user);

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

      {canChangeClaimStatus(user) && (
        <Card>
          <CardHeader><CardTitle>Change status</CardTitle></CardHeader>
          <CardContent>
            <form onSubmit={saveStatus} className="space-y-4">
              <div>
                <Label htmlFor="new-status">New status</Label>
                <select
                  id="new-status"
                  className="w-full sm:w-64 px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
                  value={newStatus}
                  disabled={saving}
                  onChange={(e) => { setNewStatus(e.target.value); setStatusError(null); setStatusSaved(false); }}
                >
                  <option value="">Select a status…</option>
                  {CLAIM_STATUSES.filter((s) => s.id !== claim.status).map((s) => (
                    <option key={s.id} value={s.id}>{s.label}</option>
                  ))}
                </select>
              </div>

              <div className="rounded-md border border-yellow-300 bg-yellow-50 p-4">
                <Label htmlFor="internal-note" className="flex items-center gap-1.5">
                  <Lock className="w-4 h-4 text-yellow-700" /> Internal note <span className="font-normal text-gray-500">(optional)</span>
                </Label>
                <Textarea
                  id="internal-note"
                  className="bg-white"
                  value={note}
                  maxLength={INTERNAL_NOTE_MAX}
                  disabled={saving}
                  placeholder="Only visible to ARTS"
                  onChange={(e) => { setNote(e.target.value); setStatusSaved(false); }}
                />
                <p className="mt-1 text-xs text-yellow-800">
                  Never shown to the client: not in the app and not in their claim queries.
                  {note.trim() && ' This status change will only appear in the ARTS history.'}
                </p>
              </div>

              {statusError && <p className="text-sm text-red-600">{statusError}</p>}
              {statusSaved && <p className="text-sm text-green-700">Status updated.</p>}

              <Button type="submit" disabled={saving || !newStatus} className="inline-flex items-center disabled:opacity-50 disabled:cursor-not-allowed">
                {saving && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
                Save status
              </Button>
            </form>
          </CardContent>
        </Card>
      )}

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
