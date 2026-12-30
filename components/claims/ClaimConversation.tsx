'use client';

import { useEffect, useState } from 'react';
import { AlertCircle, Loader2, RefreshCw } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import type { ConversationMessage } from '@/lib/claims';
import type { MessageStatus } from '@/lib/claims.logic';

const AUTHOR: Record<string, string> = { inbound: 'ARTS agent', outbound: 'User' };
const STATUS: Record<MessageStatus, { label: string; variant: 'gray' | 'blue' | 'green' | 'red' }> = {
  sending: { label: 'Sending', variant: 'gray' },
  sent: { label: 'Sent', variant: 'blue' },
  delivered: { label: 'Delivered', variant: 'green' },
  failed: { label: 'Not delivered', variant: 'red' },
};
const when = (iso: string) =>
  new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true });

/**
 * Read-only conversation of a claim, for ARTS only (the page decides who sees it). It loads on its own so a failure
 * never blocks the rest of the claim. `load` must be a stable function and return the messages oldest first.
 */
export function ClaimConversation({ claimId, load }: { claimId: string; load: (claimId: string) => Promise<ConversationMessage[]> }) {
  const [messages, setMessages] = useState<ConversationMessage[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let stale = false; // an older answer must not replace a newer one
    load(claimId)
      .then((m) => { if (!stale) { setMessages(m); setFailed(false); } })
      .catch(() => { if (!stale) setFailed(true); }) // messages already on screen stay
      .finally(() => { if (!stale) setLoading(false); });
    return () => { stale = true; };
  }, [claimId, load, attempt]);

  const reload = () => {
    setLoading(true);
    setAttempt((n) => n + 1);
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-3">
          <CardTitle>Conversation</CardTitle>
          {messages && (
            <Button variant="ghost" size="sm" onClick={reload} disabled={loading}>
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} /> Refresh
            </Button>
          )}
        </div>
      </CardHeader>
      <CardContent>
        {!messages && loading && (
          <p role="status" className="flex items-center gap-2 text-sm text-gray-600">
            <Loader2 className="w-4 h-4 animate-spin text-blue-600" /> Loading conversation...
          </p>
        )}
        {failed && !(loading && !messages) && (
          <div role="alert" className="mb-4 flex items-start gap-2 bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded text-sm">
            <AlertCircle className="w-4 h-4 mt-0.5 flex-shrink-0" />
            <span className="flex-1">We couldn&apos;t load the conversation.</span>
            <button type="button" onClick={reload} disabled={loading} className="font-medium underline disabled:opacity-60">Try again</button>
          </div>
        )}
        {messages?.length === 0 && <p className="text-sm text-gray-600">No messages yet</p>}
        {!!messages?.length && (
          <ol aria-label="Messages" className="space-y-3">
            {messages.map((m) => (
              <li
                key={m.id}
                className={`rounded-md border px-4 py-3 text-sm ${
                  m.status === 'failed' ? 'border-red-300 bg-red-50' : m.direction === 'inbound' ? 'border-blue-200 bg-blue-50' : 'border-gray-200 bg-white'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                  <p className="min-w-0 break-words">
                    <span className="font-medium text-gray-900">{AUTHOR[m.direction] ?? 'Unknown sender'}</span>
                    {m.senderEmail && <span className="text-gray-500"> · {m.senderEmail}</span>}
                  </p>
                  <time dateTime={m.createdAt} className="text-xs text-gray-500 whitespace-nowrap">{when(m.createdAt)}</time>
                </div>
                {/* Plain text on purpose: React escapes it, never render it as HTML. */}
                <p className="mt-1 text-gray-800 whitespace-pre-wrap break-words">{m.body}</p>
                {m.status && (
                  <div className="mt-2">
                    <Badge variant={STATUS[m.status].variant}>{STATUS[m.status].label}</Badge>
                  </div>
                )}
              </li>
            ))}
          </ol>
        )}
      </CardContent>
    </Card>
  );
}
