import { describe, expect, it, vi } from 'vitest';
import { openSignedDownload } from './download';

const fakeWin = (tab: { opener: unknown; location: { href: string }; close: () => void } | null) => ({
  open: vi.fn(() => tab),
  location: { href: '/dashboard/claims/1' },
});
const newTab = () => ({ opener: {} as unknown, location: { href: '' }, close: vi.fn() });

describe('openSignedDownload', () => {
  it('opens the tab before the URL request resolves (inside the click gesture), then points it at the URL', async () => {
    const tab = newTab();
    const win = fakeWin(tab);
    let resolve!: (u: string) => void;
    const pending = openSignedDownload(() => new Promise((r) => (resolve = r)), win);
    expect(win.open).toHaveBeenCalledWith('', '_blank');
    resolve('https://s/file');
    await pending;
    expect(tab.location.href).toBe('https://s/file');
    expect(tab.opener).toBeNull();
    expect(win.location.href).toBe('/dashboard/claims/1'); // the claim page stays
  });

  it('closes the tab and rethrows when the URL request fails', async () => {
    const tab = newTab();
    await expect(openSignedDownload(() => Promise.reject(new Error('Expired')), fakeWin(tab))).rejects.toThrow('Expired');
    expect(tab.close).toHaveBeenCalled();
  });

  it('falls back to the current tab when the popup is blocked', async () => {
    const win = fakeWin(null);
    await openSignedDownload(async () => 'https://s/file', win);
    expect(win.location.href).toBe('https://s/file');
  });
});
