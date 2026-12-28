type Tab = { opener: unknown; location: { href: string }; close: () => void };
type Win = { open: (url: string, target: string) => Tab | null; location: { href: string } };

/**
 * Opens a signed download URL in a new tab without leaving the current page.
 * The tab is opened synchronously, inside the click gesture, so popup blockers (Safari) allow it even though the
 * signed URL arrives after an await. Files served inline (PDF, photos) show in that tab; the claim page stays.
 * Must be called directly from the click handler, before any await.
 */
export async function openSignedDownload(getUrl: () => Promise<string>, win: Win = window as unknown as Win): Promise<void> {
  const tab = win.open('', '_blank');
  try {
    const url = await getUrl();
    if (!tab) {
      win.location.href = url; // popup blocked anyway: still deliver the file
      return;
    }
    tab.opener = null; // the file's origin gets no handle on the portal
    tab.location.href = url;
  } catch (err) {
    tab?.close();
    throw err;
  }
}
