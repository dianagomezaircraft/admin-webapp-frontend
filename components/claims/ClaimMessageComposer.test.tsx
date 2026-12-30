// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const sendMessage = vi.fn();
const retryMessage = vi.fn();
const listMessages = vi.fn();

vi.mock('@/lib/auth', () => ({ fetchWithAuth: vi.fn() }));
vi.mock('@/lib/supabase', () => ({ supabase: {} }));
vi.mock('@/lib/claims', async () => {
  const actual = await vi.importActual<typeof import('@/lib/claims')>('@/lib/claims');
  return { ...actual, claimsService: { sendMessage, retryMessage, listMessages } };
});

const { MessageError } = await import('@/lib/claims');
const { ClaimMessageComposer } = await import('./ClaimMessageComposer');

const TEXT = 'Please confirm you received IN-2026-0147.';
const FAILED = 'We could not send your message. Try again.';
const msg = (over = {}) => ({ id: 'm1', body: TEXT, status: 'sent', createdAt: '2026-12-29T10:00:00Z', ...over });

const box = () => screen.getByLabelText('Message') as HTMLTextAreaElement;
const type = (value: string) => fireEvent.change(box(), { target: { value } });
const send = () => fireEvent.click(screen.getByRole('button', { name: 'Send message' }));
const keys = () => sendMessage.mock.calls.map((c) => c[2]);
const open = () => render(<ClaimMessageComposer claimId="uuid-1" />);

beforeEach(() => {
  sendMessage.mockReset();
  retryMessage.mockReset();
  listMessages.mockReset().mockResolvedValue([]);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('ClaimMessageComposer', () => {
  it('rejects blank text without calling the server', () => {
    open();
    type('   ');
    send();
    expect(screen.getByRole('alert').textContent).toContain('Write a message first.');
    expect(sendMessage).not.toHaveBeenCalled();
  });

  it('sends the trimmed text once on double click, then clears and lists it', async () => {
    let resolve!: (v: unknown) => void;
    sendMessage.mockReturnValue(new Promise((r) => { resolve = r; }));
    open();
    type(`  ${TEXT}  `);
    const button = screen.getByRole('button', { name: 'Send message' });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(sendMessage.mock.calls[0].slice(0, 2)).toEqual(['uuid-1', TEXT]);
    expect(box().disabled).toBe(true);
    resolve(msg());
    await screen.findByText('Message sent to ARTS');
    expect(box().value).toBe('');
    expect(screen.getByRole('listitem').textContent).toContain('Sent');
  });

  it('a network failure keeps the text, and Retry reuses the same key; the next message gets a new one', async () => {
    sendMessage.mockRejectedValueOnce(new MessageError('network')).mockResolvedValue(msg());
    open();
    type(TEXT);
    send();
    await screen.findByText(FAILED);
    expect(box().value).toBe(TEXT);
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await screen.findByText('Message sent to ARTS');
    type(TEXT);
    send();
    await waitFor(() => expect(sendMessage).toHaveBeenCalledTimes(3));
    const [first, retry, next] = keys();
    expect(first).toBeTruthy();
    expect(retry).toBe(first);
    expect(next).not.toBe(first);
  });

  it('an edited text after a failure is a new message (new key)', async () => {
    sendMessage.mockRejectedValue(new MessageError('network'));
    open();
    type(TEXT);
    send();
    await screen.findByText(FAILED);
    type(`${TEXT} Thanks.`);
    send();
    await waitFor(() => expect(sendMessage).toHaveBeenCalledTimes(2));
    expect(keys()[1]).not.toBe(keys()[0]);
  });

  it('email failure lists the message as Failed and Retry calls retry, not send', async () => {
    sendMessage.mockRejectedValue(new MessageError('emailFailed', 'm9'));
    retryMessage.mockResolvedValue(msg({ id: 'm9' }));
    open();
    type(TEXT);
    send();
    await screen.findByText(FAILED);
    expect(screen.getByRole('listitem').textContent).toContain('Failed');
    expect(box().value).toBe(TEXT);
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await screen.findByText('Message sent to ARTS');
    expect(retryMessage).toHaveBeenCalledWith('uuid-1', 'm9');
    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    expect(screen.getByRole('listitem').textContent).toContain('Sent');
    expect(box().value).toBe('');
  });

  it('403 says there is no access and offers no Retry', async () => {
    sendMessage.mockRejectedValue(new MessageError('forbidden'));
    open();
    type(TEXT);
    send();
    await screen.findByText("You don't have access to this claim.");
    expect(box().value).toBe(TEXT);
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
  });

  it('after reload, a failed message from the server is still visible with Retry; agent replies are not listed', async () => {
    listMessages.mockResolvedValue([
      msg({ status: 'failed', direction: 'outbound' }),
      msg({ id: 'm2', body: 'Agent reply', direction: 'inbound', status: undefined }),
    ]);
    retryMessage.mockResolvedValue(msg());
    open();
    expect((await screen.findByRole('listitem')).textContent).toContain('Failed');
    expect(screen.queryByText('Agent reply')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Retry this message' }));
    await waitFor(() => expect(screen.getByRole('listitem').textContent).toContain('Sent'));
    expect(retryMessage).toHaveBeenCalledWith('uuid-1', 'm1');
  });
});

describe('message delivery status (C2-E3.2)', () => {
  const failed = (over = {}) => msg({ status: 'failed', attempts: 1, maxAttempts: 3, ...over });
  const row = () => screen.getByRole('listitem').textContent;
  const retryButton = () => screen.queryByRole('button', { name: 'Retry this message' });
  const tick = (ms = 10_000) => act(() => vi.advanceTimersByTimeAsync(ms));
  const openWithTimers = async () => {
    vi.useFakeTimers();
    const view = open();
    await tick(0);
    return view;
  };

  it('Retry is disabled while in flight and the message goes to Sending', async () => {
    let resolve!: (v: unknown) => void;
    listMessages.mockResolvedValue([failed({ failureReason: 'Mailbox full' })]);
    retryMessage.mockReturnValue(new Promise((r) => { resolve = r; }));
    open();
    await screen.findByRole('listitem');
    expect(row()).toContain('Mailbox full');
    const button = retryButton() as HTMLButtonElement;
    fireEvent.click(button);
    fireEvent.click(button);
    expect(button.disabled).toBe(true);
    expect(retryMessage).toHaveBeenCalledTimes(1);
    await act(async () => resolve(msg({ status: 'sending', attempts: 2 })));
    expect(row()).toContain('Sending');
    expect(retryButton()).toBeNull();
    expect(screen.queryByText('Message sent to ARTS')).toBeNull();
  });

  it.each([
    ['at the maximum', failed({ attempts: 3 }), true],
    ['refused by the server below the maximum', failed({ canRetry: false }), false],
    ['delivered, whatever canRetry says', msg({ status: 'delivered', canRetry: true }), false],
    ['in an unknown status', msg({ status: 'queued' }), false],
  ])('no Retry button when %s', async (_name, message, maxText) => {
    listMessages.mockResolvedValue([message]);
    open();
    await screen.findByRole('listitem');
    expect(retryButton()).toBeNull();
    expect(!!screen.queryByText('Maximum retries reached. Please contact ARTS.')).toBe(maxText);
  });

  it('a 409 updates the message and explains it without an error', async () => {
    listMessages.mockResolvedValue([failed()]);
    retryMessage.mockRejectedValue(new MessageError('notRetryable', 'm1', msg({ status: 'delivered' })));
    open();
    await screen.findByRole('listitem');
    fireEvent.click(retryButton()!);
    await screen.findByText('This message was already delivered.');
    expect(row()).toContain('Delivered');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('refreshes every 10 s while pending and stops at delivered', async () => {
    listMessages.mockResolvedValueOnce([msg()]).mockResolvedValue([msg({ status: 'delivered' })]);
    await openWithTimers();
    expect(row()).toContain('Sent');
    await tick(9_999);
    expect(listMessages).toHaveBeenCalledTimes(1);
    await tick(1);
    expect(row()).toContain('Delivered');
    await tick(60_000);
    expect(listMessages).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('clears the refresh timer on unmount', async () => {
    listMessages.mockResolvedValue([msg()]);
    const view = await openWithTimers();
    view.unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('a slow refresh does not undo a newer status', async () => {
    listMessages.mockResolvedValueOnce([failed({ updatedAt: '2026-12-29T10:00:00Z' }), msg({ id: 'm2' })]);
    listMessages.mockResolvedValue([failed({ updatedAt: '2026-12-29T10:00:00Z' }), msg({ id: 'm2', status: 'delivered' })]);
    retryMessage.mockResolvedValue(msg({ status: 'sending', attempts: 2, updatedAt: '2026-12-29T10:05:00Z' }));
    await openWithTimers();
    await act(async () => { fireEvent.click(retryButton()!); });
    await tick();
    expect(screen.getAllByRole('listitem')[0].textContent).toContain('Sending');
  });
});
