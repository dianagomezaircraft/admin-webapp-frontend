'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, CheckCircle2, Loader2 } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { ClaimField } from '@/components/claims/ClaimField';
import { claimsService, type Claim } from '@/lib/claims';
import { airlinesService, type Airline } from '@/lib/airlines';
import { authService } from '@/lib/auth';
import { CLAIMS_SUBMIT_ENABLED, CLAIM_SCHEMAS, CLAIM_TYPES, WIZARD_STEPS, type ClaimType } from '@/lib/claims.config';
import { buildClaimData, formValuesDiffer, validateAll, validateFields, visibleFields, type Values } from '@/lib/claims.logic';

type Files = Record<'photos' | 'other_files', File[]>;
const NO_FILES: Files = { photos: [], other_files: [] };

export default function NewClaimPage() {
  const [type, setType] = useState<ClaimType | null>(null);
  const [step, setStep] = useState(1);
  const [values, setValues] = useState<Values>({});
  const [files, setFiles] = useState<Files>(NO_FILES);
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [airlines, setAirlines] = useState<Airline[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<Claim | null>(null);
  // Same key for every retry of this claim => the server never creates two.
  const requestId = useRef(crypto.randomUUID());
  // Reporter fields seeded from the profile. Compared by value, so typing counts before blur.
  const baselineRef = useRef<Values>({});

  const dirty =
    !!type &&
    !created &&
    (formValuesDiffer(values, baselineRef.current) || files.photos.length + files.other_files.length > 0);

  // Prefill from the user profile + active airlines (all editable).
  useEffect(() => {
    (async () => {
      try {
        const data = (await airlinesService.getAll()).filter((a) => a.active);
        setAirlines(data);
        const u = authService.getUser();
        const seeded: Values = {
          reporter_name: [u?.firstName, u?.lastName].filter(Boolean).join(' '),
          email: u?.email ?? '',
          company: data.some((a) => a.id === u?.airlineId) ? (u?.airlineId as string) : '',
        };
        baselineRef.current = seeded;
        setValues((v) => ({ ...seeded, ...v }));
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load airlines. Please refresh the page.');
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  // Refresh/close, and in-app links (sidebar). App Router does not fire beforeunload for those clicks.
  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const anchor = (e.target as Element | null)?.closest?.('a');
      if (!(anchor instanceof HTMLAnchorElement)) return;
      if (anchor.target === '_blank' || anchor.hasAttribute('download')) return;
      const href = anchor.getAttribute('href');
      if (!href || href.startsWith('#') || href.startsWith('mailto:') || href.startsWith('tel:')) return;
      let next: URL;
      try {
        next = new URL(anchor.href, window.location.href);
      } catch {
        return;
      }
      if (next.origin !== window.location.origin) return;
      if (next.pathname === window.location.pathname && next.search === window.location.search) return;
      if (window.confirm('You have unsaved data. Discard it and leave this page?')) return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    document.addEventListener('click', onClick, true);
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      document.removeEventListener('click', onClick, true);
    };
  }, [dirty]);

  const stepFields = useMemo(() => (type ? visibleFields(type, values, step) : []), [type, values, step]);
  const errors = useMemo(() => validateFields(stepFields, values), [stepFields, values]);
  const touch = (key: string) => setTouched((t) => ({ ...t, [key]: true }));

  const reset = () => {
    const kept: Values = {
      reporter_name: values.reporter_name ?? '',
      email: values.email ?? '',
      phone: values.phone ?? '',
      company: values.company ?? '',
    };
    baselineRef.current = kept;
    setType(null);
    setStep(1);
    setValues(kept);
    setFiles(NO_FILES);
    setTouched({});
    setCreated(null);
    setError(null);
    requestId.current = crypto.randomUUID();
  };

  const next = () => {
    if (Object.keys(errors).length) {
      setTouched((t) => ({ ...t, ...Object.fromEntries(stepFields.map((f) => [f.key, true])) }));
      return;
    }
    setStep(step + 1);
  };

  const submit = async () => {
    if (!type || submitting) return;
    const all = validateAll(type, values);
    const badKeys = Object.keys(all);
    if (badKeys.length) {
      const first = CLAIM_SCHEMAS[type].find((f) => all[f.key]);
      setTouched((t) => ({ ...t, ...Object.fromEntries(badKeys.map((k) => [k, true])) }));
      if (first) setStep(first.step);
      return;
    }
    if (!CLAIMS_SUBMIT_ENABLED) {
      // Visual-only: nothing is sent to the API or to Storage.
      setError('Preview only: claim submission is not connected yet. Nothing was sent.');
      return;
    }
    try {
      setSubmitting(true);
      setError(null);
      const attachments = await claimsService.uploadAttachments(files, requestId.current, (done, total) => setProgress({ done, total }));
      setCreated(await claimsService.create({ type, data: buildClaimData(type, values), attachments }, requestId.current));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit claim');
    } finally {
      setSubmitting(false);
      setProgress(null);
    }
  };

  const display = (key: string, v: string) =>
    key === 'company' ? (airlines.find((a) => a.id === v) ? `${airlines.find((a) => a.id === v)!.name} (${airlines.find((a) => a.id === v)!.code})` : v) : v;

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <Loader2 className="w-8 h-8 animate-spin text-blue-600" />
      </div>
    );
  }

  // ------------------------------------------------------------ confirmation
  if (created) {
    return (
      <div className="max-w-2xl mx-auto">
        <Card>
          <CardContent className="p-10 text-center space-y-4">
            <CheckCircle2 className="w-12 h-12 text-green-600 mx-auto" />
            <h2 className="text-2xl font-bold text-gray-900">Confirmation</h2>
            <p className="text-gray-600">Your claim has been submitted successfully.</p>
            <p className="text-sm text-gray-500">Claim number</p>
            <p className="text-3xl font-mono font-bold text-gray-900">{created.number}</p>
            <div className="flex justify-center gap-3 pt-4">
              <Link href="/dashboard/claims"><Button>View my claims</Button></Link>
              <Button variant="secondary" onClick={reset}>Report another claim</Button>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  // ------------------------------------------------------------ type picker
  if (!type) {
    return (
      <div className="max-w-3xl mx-auto space-y-6">
        <div>
          <Link href="/dashboard/claims" className="inline-flex items-center text-sm text-gray-600 hover:text-gray-900 mb-4">
            <ArrowLeft className="w-4 h-4 mr-1" /> Back to Claims
          </Link>
          <h2 className="text-2xl font-bold text-gray-900">New claim</h2>
          <p className="text-gray-600 mt-1">What type of claim do you want to report?</p>
        </div>
        {error && <p className="text-sm text-red-600">{error}</p>}
        <div className="grid sm:grid-cols-2 gap-4">
          {CLAIM_TYPES.map((t) => (
            <button key={t.id} type="button" onClick={() => setType(t.id)} className="text-left">
              <Card className="h-full hover:border-blue-500 transition-colors">
                <CardContent className="p-5">
                  <p className="font-semibold text-gray-900">{t.label}</p>
                  <p className="text-sm text-gray-600 mt-1">{t.description}</p>
                </CardContent>
              </Card>
            </button>
          ))}
        </div>
      </div>
    );
  }

  // ------------------------------------------------------------ wizard
  const typeLabel = CLAIM_TYPES.find((t) => t.id === type)!.label;
  const review = step === 4 ? visibleFields(type, values).filter((f) => f.type !== 'file' && f.key !== 'description' && values[f.key]?.trim()) : [];

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div>
        <button
          type="button"
          className="inline-flex items-center text-sm text-gray-600 hover:text-gray-900 mb-4"
          onClick={() => {
            if (!dirty || confirm('You have unsaved data. Discard it and go back?')) reset();
          }}
        >
          <ArrowLeft className="w-4 h-4 mr-1" /> Change claim type
        </button>
        <h2 className="text-2xl font-bold text-gray-900">New {typeLabel} claim</h2>
      </div>

      <ol className="flex gap-2 text-sm">
        {WIZARD_STEPS.map((s) => (
          <li key={s.step} className={`flex-1 rounded px-3 py-2 text-center ${s.step === step ? 'bg-blue-600 text-white' : s.step < step ? 'bg-blue-100 text-blue-800' : 'bg-gray-100 text-gray-500'}`}>
            {s.step}. {s.label}
          </li>
        ))}
      </ol>

      <Card>
        <CardContent className="p-6 space-y-5">
          {stepFields.map((f) => (
            <ClaimField
              key={f.key}
              field={f}
              value={values[f.key] ?? ''}
              error={touched[f.key] ? errors[f.key] : undefined}
              airlines={airlines}
              files={f.key === 'photos' || f.key === 'other_files' ? files[f.key] : []}
              onChange={(k, v) => setValues((s) => ({ ...s, [k]: v }))}
              onTouch={touch}
              onFiles={(k, list) => setFiles((s) => ({ ...s, [k]: list }))}
            />
          ))}

          {step === 4 && (
            <div className="border-t border-gray-200 pt-5">
              <h3 className="font-semibold text-gray-900 mb-3">Review</h3>
              <dl className="grid sm:grid-cols-2 gap-x-6 gap-y-2 text-sm">
                {review.map((f) => (
                  <div key={f.key}>
                    <dt className="text-gray-500">{f.label}</dt>
                    <dd className="text-gray-900 break-words">{display(f.key, values[f.key])}</dd>
                  </div>
                ))}
                <div>
                  <dt className="text-gray-500">Attachments</dt>
                  <dd className="text-gray-900">{files.photos.length} photos, {files.other_files.length} other files</dd>
                </div>
              </dl>
            </div>
          )}

          {error && <p className="text-sm text-red-600">{error}</p>}
          {progress && (
            <div>
              <div className="h-2 rounded bg-gray-200"><div className="h-2 rounded bg-blue-600" style={{ width: `${progress.total ? (progress.done / progress.total) * 100 : 100}%` }} /></div>
              <p className="mt-1 text-xs text-gray-500">Uploading files {progress.done}/{progress.total}</p>
            </div>
          )}
        </CardContent>
      </Card>

      <div className="flex justify-between">
        <Button variant="secondary" disabled={step === 1 || submitting} onClick={() => setStep(step - 1)}>Back</Button>
        {step < 4 ? (
          <Button onClick={next} disabled={Object.keys(errors).length > 0 && stepFields.some((f) => touched[f.key] && errors[f.key])}>Next</Button>
        ) : (
          <Button onClick={submit} disabled={submitting}>
            {submitting ? <><Loader2 className="w-4 h-4 mr-2 inline animate-spin" />Submitting...</> : 'Submit'}
          </Button>
        )}
      </div>
    </div>
  );
}
