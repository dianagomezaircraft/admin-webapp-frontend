'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, Loader2 } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Textarea } from '@/components/ui/Textarea';
import { claimsService, MessageError, type ClaimMessage } from '@/lib/claims';
import { MESSAGE_MAX_ATTEMPTS, MESSAGE_MAX_LENGTH, MESSAGE_POLL_MS } from '@/lib/claims.config';
import { buildMessagePayload, canRetryMessage, hasPendingMessages, messageStatusInfo } from '@/lib/claims.logic';

const FAILED = 'We could not send your message. Try again.';
const ERRORS: Record<MessageError['code'], string> = {
  forbidden: "You don't have access to this claim.",
  validation: 'The message was rejected. Check the text and try again.',
  emailFailed: FAILED,
  notRetryable: 'This message can no longer be retried.',
  network: FAILED,
  unknown: FAILED,
};

const notRetryableNotice = (status?: string) => {
  if (status === 'delivered') return 'This message was already delivered.';
  if (status === 'sent') return 'This message was already sent.';
  if (status === 'sending') return 'This message is already being sent.';
  return ERRORS.notRetryable;
};

// One logical message: the key survives retries of the same text; `messageId` exists once the server saved it.
type Attempt = { body: string; key: string; messageId: string | null };

export function ClaimMessageComposer({ claimId }: { claimId: string }) {
  const [text, setText] = useState('');
  const [messages, setMessages] = useState<ClaimMessage[]>([]);
  const [listFailed, setListFailed] = useState(false);
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState<{ text: string; retry: boolean } | null>(null);
  const attempt = useRef<Attempt | null>(null);
  const busy = useRef(false); // blocks a double click before the re-render disables the buttons

  const upsert = useCallback((message: ClaimMessage) => {
    setMessages((list) => list.some((m) => m.id === message.id)
      ? list.map((m) => (m.id === message.id ? { ...m, ...message } : m))
      : [...list, message]);
  }, []);

  const load = useCallback(
    () => claimsService.listMessages(claimId).then(
      (all) => {
        // Agent replies (inbound) are not part of this list. Messages sent while loading are kept.
        const mine = all.filter((m) => m.direction !== 'inbound');
        setMessages((list) => [
          // A slow answer must not undo a newer status (e.g. a Retry made while this request was in flight).
          ...mine.map((m) => {
            const known = list.find((x) => x.id === m.id);
            return known?.updatedAt && m.updatedAt && known.updatedAt > m.updatedAt ? known : m;
          }),
          ...list.filter((m) => !mine.some((x) => x.id === m.id)),
        ]);
        setListFailed(false);
      },
      () => setListFailed(true),
    ),
    [claimId],
  );
  useEffect(() => { load(); }, [load]);

  // Re-read while a delivery result is pending; the next read is scheduled only after the previous one answers.
  // ponytail: no backoff or cap, so a message stuck in `sent` is polled while the page is open.
  const pending = hasPendingMessages(messages);
  useEffect(() => {
    if (!pending) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      timer = setTimeout(async () => {
        await load();
        if (!stopped) schedule();
      }, MESSAGE_POLL_MS);
    };
    schedule();
    return () => { stopped = true; clearTimeout(timer); };
  }, [pending, load]);

  /** Runs one send/retry at a time and reports whether it succeeded. */
  const run = async (request: () => Promise<ClaimMessage>, onFail: (err: MessageError) => void) => {
    if (busy.current) return false;
    busy.current = true;
    setSending(true);
    setNotice('');
    setError(null);
    let ok = false;
    try {
      const message = await request();
      const status = message.status ?? 'sent';
      upsert({ ...message, status });
      if (status === 'sent' || status === 'delivered') setNotice('Message sent to ARTS');
      ok = true;
    } catch (err) {
      onFail(err instanceof MessageError ? err : new MessageError('unknown'));
    }
    busy.current = false;
    setSending(false);
    return ok;
  };

  /** A 409 is not an error for the user: show the message as it is now and say why. */
  const showNotRetryable = (err: MessageError) => {
    if (err.current) upsert(err.current);
    else load();
    setNotice(notRetryableNotice(err.current?.status));
  };

  const submit = async () => {
    const payload = buildMessagePayload(text);
    if (!payload.ok) {
      setError({ text: payload.error, retry: false });
      return;
    }
    const { body } = payload;
    if (attempt.current?.body !== body) attempt.current = { body, key: crypto.randomUUID(), messageId: null };
    const current = attempt.current;
    const ok = await run(
      () => (current.messageId
        ? claimsService.retryMessage(claimId, current.messageId)
        : claimsService.sendMessage(claimId, body, current.key)),
      (err) => {
        if (err.code === 'notRetryable') {
          // Already on its way or delivered: nothing left to send, so the draft goes too.
          if (err.current && err.current.status !== 'failed') {
            attempt.current = null;
            setText('');
          }
          showNotRetryable(err);
          return;
        }
        if (err.messageId) {
          current.messageId = err.messageId;
          upsert({ id: err.messageId, body, status: 'failed', attempts: 1, maxAttempts: MESSAGE_MAX_ATTEMPTS, createdAt: new Date().toISOString() });
          load(); // the server has the real attempt count
        }
        setError({ text: ERRORS[err.code], retry: err.code !== 'forbidden' && err.code !== 'validation' });
      },
    );
    if (ok) {
      attempt.current = null;
      setText('');
    }
  };

  const retryListed = async (message: ClaimMessage) => {
    const ok = await run(
      () => claimsService.retryMessage(claimId, message.id),
      (err) => {
        if (err.code === 'notRetryable') return showNotRetryable(err);
        setError({ text: ERRORS[err.code], retry: false }); // the row keeps its own Retry
        load();
      },
    );
    if (ok && attempt.current?.messageId === message.id) {
      attempt.current = null;
      setText('');
    }
  };

  return (
    <Card>
      <CardHeader><CardTitle>Message to ARTS</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        <div>
          <label htmlFor="claim-message" className="text-sm font-medium text-gray-700">Message</label>
          <Textarea
            id="claim-message"
            value={text}
            maxLength={MESSAGE_MAX_LENGTH}
            disabled={sending}
            onChange={(e) => { setText(e.target.value); setError(null); setNotice(''); }}
          />
          <p className="text-xs text-gray-500 text-right">{text.length}/{MESSAGE_MAX_LENGTH}</p>
        </div>
        {error && (
          <div role="alert" className="flex items-start space-x-2 bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded text-sm">
            <AlertCircle className="w-4 h-4 mt-0.5 flex-shrink-0" />
            <span className="flex-1">{error.text}</span>
            {error.retry && <button type="button" onClick={submit} className="font-medium underline">Retry</button>}
          </div>
        )}
        <p role="status" className="text-sm text-green-700">{notice}</p>
        <Button onClick={submit} disabled={sending}>
          {sending ? (<><Loader2 className="w-4 h-4 mr-2 animate-spin inline" />Sending...</>) : 'Send message'}
        </Button>
        {listFailed && (
          <p className="text-sm text-gray-600">
            We couldn&apos;t load your previous messages. <button type="button" onClick={load} className="font-medium underline">Reload messages</button>
          </p>
        )}
        {messages.length > 0 && (
          <ul className="divide-y divide-gray-200 border-t border-gray-200">
            {messages.map((m) => {
              const info = m.status ? messageStatusInfo(m.status) : null;
              const failed = m.status === 'failed';
              const retryable = failed && (m.canRetry ?? canRetryMessage(m));
              const exhausted = failed && !retryable && (m.attempts ?? 1) >= (m.maxAttempts ?? MESSAGE_MAX_ATTEMPTS);
              return (
                <li key={m.id} className="py-2 text-sm">
                  <p className="text-gray-900 whitespace-pre-wrap break-words">{m.body}</p>
                  <div className="mt-1 flex items-center gap-2 text-xs text-gray-500">
                    <span>{new Date(m.createdAt).toLocaleString()}</span>
                    {info && <Badge variant={info.variant}>{info.label}</Badge>}
                    {retryable && (
                      <button type="button" onClick={() => retryListed(m)} disabled={sending} aria-label="Retry this message" className="font-medium underline disabled:opacity-50">Retry</button>
                    )}
                  </div>
                  {failed && m.failureReason && <p className="mt-1 text-xs text-red-700">{m.failureReason}</p>}
                  {exhausted && <p className="mt-1 text-xs text-red-700">Maximum retries reached. Please contact ARTS.</p>}
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
