'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, Loader2 } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Textarea } from '@/components/ui/Textarea';
import { claimsService, MessageError, type ClaimMessage } from '@/lib/claims';
import { MESSAGE_MAX_LENGTH } from '@/lib/claims.config';
import { buildMessagePayload } from '@/lib/claims.logic';

const FAILED = 'We could not send your message. Try again.';
const ERRORS: Record<MessageError['code'], string> = {
  forbidden: "You don't have access to this claim.",
  validation: 'The message was rejected. Check the text and try again.',
  emailFailed: FAILED,
  network: FAILED,
  unknown: FAILED,
};

// One logical message: the key survives retries of the same text; `messageId` exists once the server saved it.
type Attempt = { body: string; key: string; messageId: string | null };

export function ClaimMessageComposer({ claimId }: { claimId: string }) {
  const [text, setText] = useState('');
  const [messages, setMessages] = useState<ClaimMessage[]>([]);
  const [listFailed, setListFailed] = useState(false);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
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
        setMessages((list) => [...mine, ...list.filter((m) => !mine.some((x) => x.id === m.id))]);
        setListFailed(false);
      },
      () => setListFailed(true),
    ),
    [claimId],
  );
  useEffect(() => { load(); }, [load]);

  /** Runs one send/retry at a time and reports whether it succeeded. */
  const run = async (request: () => Promise<ClaimMessage>, onFail: (err: MessageError) => void) => {
    if (busy.current) return false;
    busy.current = true;
    setSending(true);
    setSent(false);
    setError(null);
    let ok = false;
    try {
      const message = await request();
      upsert({ ...message, status: message.status ?? 'sent' });
      setSent(true);
      ok = true;
    } catch (err) {
      onFail(err instanceof MessageError ? err : new MessageError('unknown'));
    }
    busy.current = false;
    setSending(false);
    return ok;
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
        if (err.messageId) {
          current.messageId = err.messageId;
          upsert({ id: err.messageId, body, status: 'failed', createdAt: new Date().toISOString() });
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
      (err) => setError({ text: ERRORS[err.code], retry: false }), // the row keeps its own Retry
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
            onChange={(e) => { setText(e.target.value); setError(null); setSent(false); }}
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
        <p role="status" className="text-sm text-green-700">{sent ? 'Message sent to ARTS' : ''}</p>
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
            {messages.map((m) => (
              <li key={m.id} className="py-2 text-sm">
                <p className="text-gray-900 whitespace-pre-wrap break-words">{m.body}</p>
                <div className="mt-1 flex items-center gap-2 text-xs text-gray-500">
                  <span>{new Date(m.createdAt).toLocaleString()}</span>
                  {m.status && <Badge variant={m.status === 'failed' ? 'red' : 'green'}>{m.status === 'failed' ? 'Failed' : 'Sent'}</Badge>}
                  {m.status === 'failed' && (
                    <button type="button" onClick={() => retryListed(m)} disabled={sending} aria-label="Retry this message" className="font-medium underline">Retry</button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
