'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, Loader2, Lock, X } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Label } from '@/components/ui/Label';
import { Textarea } from '@/components/ui/Textarea';
import { StatusConflictError } from '@/lib/claims';
import { buildStatusUpdate, INTERNAL_NOTE_MAX, nextStatuses, statusLabel, type StatusUpdateBody } from '@/lib/claims.logic';

/**
 * ARTS status change: select (only transitions the backend allows) + confirm modal with an optional internal note.
 * Status and note go to `submit` together (one PATCH). On any failure the modal stays open and keeps the note.
 * The note is rendered by React as plain text everywhere (never as HTML).
 */
export function ClaimStatusChange({ claimNumber, currentStatus, submit, onConflict }: {
  claimNumber: string;
  currentStatus: string;
  /** Resolves once saved (the page refreshes the claim inside it); rejects on failure. */
  submit: (body: StatusUpdateBody) => Promise<void>;
  /**
   * Someone else changed the status first (409). Receives the real status when the backend sent one (null if its
   * shape was not recognised); the page reloads the claim so the next confirm uses the right expectedStatus.
   */
  onConflict: (currentStatus: string | null) => void | Promise<void>;
}) {
  const [pendingStatus, setPendingStatus] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false); // blocks a second click before React re-renders the disabled button

  const close = useCallback(() => {
    setPendingStatus(null);
    setNote('');
    setError(null);
  }, []);

  const confirm = async () => {
    if (inFlight.current || !pendingStatus) return;
    const update = buildStatusUpdate(currentStatus, pendingStatus, note);
    if (!update.ok) {
      setError(update.error);
      return;
    }
    inFlight.current = true;
    setSaving(true);
    setError(null);
    try {
      await submit(update.body);
      close();
    } catch (err) {
      if (err instanceof StatusConflictError) {
        const to = err.currentStatus ? ` to ${statusLabel(err.currentStatus).label}` : '';
        setError(`Another user already changed the status${to}. Review it and confirm again if the change still applies.`);
        await Promise.resolve(onConflict(err.currentStatus)).catch(() => undefined);
      } else {
        setError("We couldn't update the status. Please try again.");
      }
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  };

  const options = [currentStatus, ...nextStatuses(currentStatus)];

  return (
    <>
      <div className="mt-3 flex items-center gap-2">
        <label htmlFor="claim-status" className="text-sm font-medium text-gray-700">Status</label>
        <select
          id="claim-status"
          value={currentStatus}
          disabled={saving || options.length === 1}
          onChange={(e) => e.target.value !== currentStatus && setPendingStatus(e.target.value)}
          className="px-3 py-1.5 border border-gray-300 rounded-md text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:bg-gray-100"
        >
          {options.map((s) => <option key={s} value={s}>{statusLabel(s).label}</option>)}
        </select>
      </div>

      {pendingStatus && (
        <StatusConfirmModal
          number={claimNumber}
          from={statusLabel(currentStatus).label}
          to={statusLabel(pendingStatus).label}
          note={note}
          onNoteChange={(v) => { setNote(v); setError(null); }}
          saving={saving}
          error={error}
          onConfirm={confirm}
          onClose={close}
        />
      )}
    </>
  );
}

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
                disabled={saving}
                placeholder="Context for the ARTS team"
                aria-describedby="internal-note-help"
                onChange={(e) => onNoteChange(e.target.value)}
              />
              <div className="mt-1 flex justify-between gap-3 text-xs text-yellow-800">
                <p id="internal-note-help">
                  <strong>Only visible to ARTS.</strong> The client sees the new status, never this note (not in the app, not in the API).
                </p>
                {/* No maxLength on purpose: the browser would cut a long paste silently. Over the limit is flagged and blocked on confirm. */}
                <span className={`shrink-0 tabular-nums ${note.length > INTERNAL_NOTE_MAX ? 'text-red-700 font-semibold' : ''}`}>
                  {note.length} / {INTERNAL_NOTE_MAX}
                </span>
              </div>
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
