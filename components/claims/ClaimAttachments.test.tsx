// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ClaimAttachments, type Attachment } from './ClaimAttachments';

const att = (id: string, name: string): Attachment => ({ id, name, sizeLabel: '1.2 MB', mimeType: 'application/pdf', url: '', isPhoto: false });

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('ClaimAttachments', () => {
  it('claim without attachments: shows "No attachments" and requests nothing', () => {
    const getUrl = vi.fn();
    render(<ClaimAttachments attachments={[]} getUrl={getUrl} />);
    expect(screen.getByText('No attachments')).toBeTruthy();
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    expect(getUrl).not.toHaveBeenCalled();
  });

  it('claim with several attachments: lists them all and opens the URL signed for the clicked one', async () => {
    const tab = { opener: {} as unknown, location: { href: '' }, close: vi.fn() };
    vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);
    const getUrl = vi.fn(async (id: string) => `https://storage.test/${id}?token=fresh`);
    render(<ClaimAttachments attachments={[att('a1', 'report.pdf'), att('a2', 'photo.jpg'), att('a3', 'invoice.pdf')]} getUrl={getUrl} />);

    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['report.pdf', 'photo.jpg', 'invoice.pdf']);
    // Signed URLs are never rendered up front.
    expect(document.body.innerHTML).not.toContain('storage.test');

    fireEvent.click(screen.getByRole('button', { name: 'photo.jpg' }));
    await waitFor(() => expect(tab.location.href).toBe('https://storage.test/a2?token=fresh'));
    expect(getUrl).toHaveBeenCalledExactlyOnceWith('a2');
    expect(tab.opener).toBeNull();
  });

  it('error signing the URL: shows the error on that attachment, closes the tab, and a retry asks again', async () => {
    const tab = { opener: {} as unknown, location: { href: '' }, close: vi.fn() };
    vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);
    const getUrl = vi.fn().mockRejectedValueOnce(new Error('Expired')).mockResolvedValueOnce('https://storage.test/a1');
    render(<ClaimAttachments attachments={[att('a1', 'report.pdf'), att('a2', 'photo.jpg')]} getUrl={getUrl} />);

    fireEvent.click(screen.getByRole('button', { name: 'report.pdf' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain("We couldn't download this file");
    expect(alert.closest('li')?.textContent).toContain('report.pdf');
    expect(tab.close).toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'report.pdf' }));
    await waitFor(() => expect(tab.location.href).toBe('https://storage.test/a1'));
    expect(getUrl).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
