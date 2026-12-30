// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ConversationMessage } from '@/lib/claims';
import { ClaimConversation } from './ClaimConversation';

const msg = (id: string, over: Partial<ConversationMessage> = {}): ConversationMessage => ({
  id, direction: 'outbound', senderEmail: 'emma@airline.test', body: `text ${id}`, createdAt: '2026-12-27T14:10:00Z', status: null, ...over,
});
const items = () => screen.getAllByRole('listitem');

afterEach(cleanup);

describe('ClaimConversation', () => {
  it('shows a loading state, then the empty state with 0 messages', async () => {
    render(<ClaimConversation claimId="c1" load={vi.fn().mockResolvedValue([])} />);
    expect(screen.getByRole('status').textContent).toContain('Loading conversation');
    expect(await screen.findByText('No messages yet')).toBeTruthy();
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('1 message: author, email, date and text', async () => {
    render(<ClaimConversation claimId="c1" load={vi.fn().mockResolvedValue([msg('1')])} />);
    const [item] = await screen.findAllByRole('listitem');
    expect(item.textContent).toContain('User · emma@airline.test');
    expect(item.textContent).toContain('text 1');
    expect(item.querySelector('time')?.dateTime).toBe('2026-12-27T14:10:00Z');
    expect(item.querySelector('time')?.textContent).toContain('2026');
  });

  it('several messages keep the given order and tell the user from the agent', async () => {
    const list = [msg('1'), msg('2', { direction: 'inbound', senderEmail: 'agent@arts.test' }), msg('3')];
    render(<ClaimConversation claimId="c1" load={vi.fn().mockResolvedValue(list)} />);
    await screen.findByText('text 1');
    expect(items().map((i) => i.querySelector('p')?.textContent)).toEqual([
      'User · emma@airline.test', 'ARTS agent · agent@arts.test', 'User · emma@airline.test',
    ]);
  });

  it('each status has its own label and a failed message stands out; an unknown status says nothing', async () => {
    const list = [
      msg('1', { status: 'delivered' }), msg('2', { status: 'failed' }), msg('3'), msg('4', { status: 'sending' }), msg('5', { status: 'sent' }),
    ];
    render(<ClaimConversation claimId="c1" load={vi.fn().mockResolvedValue(list)} />);
    await screen.findByText('text 1');
    const [ok, failed, unknown, sending, sent] = items();
    expect(within(ok).getByText('Delivered')).toBeTruthy();
    expect(within(failed).getByText('Not delivered')).toBeTruthy();
    expect(failed.className).toContain('red');
    expect(ok.className).not.toContain('red');
    expect(within(sending).getByText('Sending')).toBeTruthy();
    expect(within(sent).getByText('Sent')).toBeTruthy();
    expect(unknown.textContent).not.toMatch(/deliver|sen[dt]/i);
  });

  it('HTML in a message is shown as text', async () => {
    const body = '<img src=x onerror=alert(1)><b>hi</b>';
    render(<ClaimConversation claimId="c1" load={vi.fn().mockResolvedValue([msg('1', { body })])} />);
    expect(await screen.findByText(body)).toBeTruthy();
    expect(document.querySelector('img, b')).toBeNull();
  });

  it('error, then "Try again" loads the messages', async () => {
    const load = vi.fn().mockRejectedValueOnce(new Error('500')).mockResolvedValueOnce([msg('1')]);
    render(<ClaimConversation claimId="c1" load={load} />);
    expect((await screen.findByRole('alert')).textContent).toContain("couldn't load the conversation");
    expect(screen.queryByText('No messages yet')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('text 1')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('Refresh brings a new reply; if a refresh fails the messages stay', async () => {
    const load = vi.fn().mockResolvedValueOnce([msg('1')])
      .mockResolvedValueOnce([msg('1'), msg('2', { direction: 'inbound' })])
      .mockRejectedValueOnce(new Error('offline'));
    render(<ClaimConversation claimId="c1" load={load} />);
    await screen.findByText('text 1');
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    expect(await screen.findByText('text 2')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(items()).toHaveLength(2);
  });
});
