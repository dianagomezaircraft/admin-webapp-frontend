'use client';

import { useCallback, useEffect, useState } from 'react';
import { notFound, useParams } from 'next/navigation';
import Link from 'next/link';
import { AlertCircle, ArrowLeft, Loader2, Lock, Paperclip, X } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Label } from '@/components/ui/Label';
import { Textarea } from '@/components/ui/Textarea';
import { ClaimHistory } from '@/components/claims/ClaimHistory';
import { claimsService, type Claim } from '@/lib/claims';
import { authService } from '@/lib/auth';
import { buildHistory, buildStatusUpdate, canChangeClaimStatus, claimFormRows, INTERNAL_NOTE_MAX, statusLabel, visibleEvents } from '@/lib/claims.logic';
import { CLAIM_DETAIL_FIELDS, CLAIM_STATUSES, CLAIM_TYPES } from '@/lib/claims.config';

// Same-tab anchor click: not blocked as a popup after the await (Safari), and the file is served by storage directly.
function openDownload(url: string, name: string) {
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  link.remove();
}

const SHOWN_ELSEWHERE = ['time', 'date', 'airline', 'type'];

const show = (v: string | boolean | null | undefined) => (typeof v === 'boolean' ? (v ? 'Yes' : 'No') : v);

function StatusConfirmModal({ number, from, to, note, onNoteChange, saving, error, onConfirm, onClose }: {
  number: string; from: string; to: string; note: string; onNoteChange: (note: string) => void;
  saving: boolean; error: string | null; onConfirm: () => void; onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !saving && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [saving, onClose]);

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4" role="dialog" aria-modal="true" aria-labelledby="status-modal-title">
      <Card className="w-full max-w-md">
        <CardContent className="p-0">
          <div className="flex items-start justify-between p-6 border-b border-gray-200">
            <h3 id="status-modal-title" className="text-lg font-semibold text-gray-900">Change claim status?</h3>
            <button onClick={onClose} disabled={saving} aria-label="Close" className="text-gray-400 hover:text-gray-600 transition-colors disabled:opacity-40">
              <X className="w-5 h-5" />
            </button>
          </div>
          <div className="p-6 space-y-4">
            <p className="text-sm text-gray-700">
              Claim <span className="font-mono font-semibold">{number}</span> will change from <strong>{from}</strong> to <strong>{to}</strong>.
            </p>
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
                onChange={(e) => onNoteChange(e.target.value)}
              />
              <p className="mt-1 text-xs text-yellow-800">
                Never shown to the client: not in the app and not in their claim queries.
                {note.trim() && ' This status change will only appear in the ARTS history.'}
              </p>
            </div>
            {error && (
              <div role="alert" className="flex items-start space-x-2 bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded text-sm">
                <AlertCircle className="w-4 h-4 mt-0.5 flex-shrink-0" />
                <span>{error}</span>
              </div>
            )}
          </div>
          <div className="flex justify-end space-x-3 p-6 border-t border-gray-200">
            <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
            <Button onClick={onConfirm} disabled={saving}>
              {saving ? (<><Loader2 className="w-4 h-4 mr-2 animate-spin inline" />Updating...</>) : 'Confirm change'}
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

export default function ClaimDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [claim, setClaim] = useState<Claim | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [user, setUser] = useState<ReturnType<typeof authService.getUser>>(null);
  const [pendingStatus, setPendingStatus] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [refreshWarning, setRefreshWarning] = useState(false);
  const [downloading, setDownloading] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  // The signed URL expires, so it is requested on every click and never kept.
  const download = async (attachmentId: string, name: string) => {
    if (downloading || !claim) return;
    setDownloading(attachmentId);
    setDownloadError(null);
    try {
      openDownload(await claimsService.getAttachmentUrl(claim.id, attachmentId), name);
    } catch {
      setDownloadError(attachmentId);
    } finally {
      setDownloading(null);
    }
  };

  const closeModal = useCallback(() => {
    setPendingStatus(null);
    setNote('');
    setStatusError(null);
  }, []);

  const confirmStatus = async () => {
    if (saving || !pendingStatus || !claim) return; // no double submit
    // A typed note is always sent as internal (ARTS only); without one the change is a normal event.
    const update = buildStatusUpdate(claim.status, pendingStatus, note);
    if (!update.ok) {
      setStatusError(update.error);
      return;
    }
    setSaving(true);
    setStatusError(null);
    try {
      // Update badge/select right away from the PATCH response; the GET below fills in the History.
      const saved = await claimsService.updateStatus(id, update.body);
      setClaim((c) => (c ? { ...c, status: saved ?? pendingStatus } : c));
    } catch {
      setStatusError("We couldn't update the status. Please try again.");
      setSaving(false);
      return;
    }
    // Saved. Re-read quietly (no full-page spinner) so badge, select and History update.
    try {
      setClaim(await claimsService.getById(id));
      setRefreshWarning(false);
    } catch {
      setRefreshWarning(true);
    }
    setSaving(false);
    closeModal();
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
          <div className="mt-3 flex items-center gap-2">
            <label htmlFor="claim-status" className="text-sm font-medium text-gray-700">Status</label>
            <select
              id="claim-status"
              value={claim.status}
              disabled={saving}
              onChange={(e) => e.target.value !== claim.status && setPendingStatus(e.target.value)}
              className="px-3 py-1.5 border border-gray-300 rounded-md text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              {!CLAIM_STATUSES.some((s) => s.id === claim.status) && <option value={claim.status}>{st.label}</option>}
              {CLAIM_STATUSES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
            </select>
          </div>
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

      <Card>
        <CardHeader><CardTitle>Attachments</CardTitle></CardHeader>
        <CardContent>
          {claim.attachments.length === 0 ? (
            <p className="text-sm text-gray-600">No attachments</p>
          ) : (
            <ul className="space-y-2">
              {claim.attachments.map((a) => (
                <li key={a.id} className="text-sm">
                  <div className="flex items-center gap-2">
                    <Paperclip className="w-4 h-4 text-gray-400" />
                    <button
                      type="button"
                      onClick={() => download(a.id, a.name)}
                      disabled={downloading === a.id}
                      className="text-blue-600 hover:underline disabled:opacity-60 text-left"
                    >
                      {a.name}
                    </button>
                    <span className="text-gray-500">{a.sizeLabel}</span>
                    {downloading === a.id && <Loader2 className="w-4 h-4 animate-spin text-blue-600" aria-label="Downloading" />}
                  </div>
                  {downloadError === a.id && (
                    <p role="alert" className="ml-6 mt-1 text-red-700">We couldn&apos;t download this file. Please try again.</p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <ClaimHistory events={events} />

      <Link href="/dashboard/claims"><Button variant="secondary">Back to Claims</Button></Link>

      {pendingStatus && (
        <StatusConfirmModal
          number={claim.number}
          from={st.label}
          to={statusLabel(pendingStatus).label}
          note={note}
          onNoteChange={(v) => { setNote(v); setStatusError(null); }}
          saving={saving}
          error={statusError}
          onConfirm={confirmStatus}
          onClose={closeModal}
        />
      )}
    </div>
  );
}
