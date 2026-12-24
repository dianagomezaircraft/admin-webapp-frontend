'use client';

import { useState } from 'react';
import { Loader2, Paperclip } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { openSignedDownload } from '@/lib/download';
import type { Claim } from '@/lib/claims';

export type Attachment = Claim['attachments'][number];

/**
 * Attachments card. The signed URL expires, so `getUrl` is called on every click and its result is never kept
 * or rendered. The new tab is opened inside the click (before any await) so Safari does not block it.
 */
export function ClaimAttachments({ attachments, getUrl }: {
  attachments: Attachment[];
  getUrl: (attachmentId: string) => Promise<string>;
}) {
  const [downloading, setDownloading] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  const download = async (attachmentId: string) => {
    if (downloading) return;
    setDownloading(attachmentId);
    setDownloadError(null);
    try {
      await openSignedDownload(() => getUrl(attachmentId));
    } catch {
      setDownloadError(attachmentId);
    } finally {
      setDownloading(null);
    }
  };

  return (
    <Card>
      <CardHeader><CardTitle>Attachments</CardTitle></CardHeader>
      <CardContent>
        {attachments.length === 0 ? (
          <p className="text-sm text-gray-600">No attachments</p>
        ) : (
          <ul className="space-y-2">
            {attachments.map((a) => (
              <li key={a.id} className="text-sm">
                <div className="flex items-center gap-2">
                  <Paperclip className="w-4 h-4 text-gray-400" />
                  <button
                    type="button"
                    onClick={() => download(a.id)}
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
  );
}
