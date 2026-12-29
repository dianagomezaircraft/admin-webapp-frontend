import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { ClaimHistory } from './ClaimHistory';
import { buildHistory, groupByDay } from '@/lib/claims.logic';

const NOW = new Date(2026, 11, 16, 15, 0); // Dec 16, 2026 3:00 PM local
const at = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m).toISOString();
const ev = (id: string, status: string | null, createdAt: string, extra = {}) =>
  ({ id, status, title: status ? '' : 'Note', note: null, internal: false, createdAt, ...extra });
const html = (events: ReturnType<typeof ev>[]) => renderToStaticMarkup(<ClaimHistory events={buildHistory(events)} now={NOW} />);

describe('groupByDay', () => {
  it('labels Today, Yesterday and older dates (local time)', () => {
    const g = groupByDay([{ createdAt: at(16, 9) }, { createdAt: at(15, 23, 30) }, { createdAt: at(10, 8) }], NOW);
    expect(g.map((x) => x.label)).toEqual(['Today', 'Yesterday', 'Dec 10, 2026']);
  });
  it('keeps events of the same day together', () => {
    expect(groupByDay([{ createdAt: at(16, 9) }, { createdAt: at(16, 8) }], NOW)).toHaveLength(1);
  });
});

describe('ClaimHistory', () => {
  it('single event: no toggle, shows state, time and Current status', () => {
    const out = html([ev('a', 'open', at(16, 9, 5), { title: 'Claim received' })]);
    expect(out).toContain('Today');
    expect(out).toContain('Open');
    expect(out).toContain('Claim received');
    expect(out).toContain('9:05 AM');
    expect(out).toContain('Current status');
    expect(out).not.toContain('Show all');
  });

  it('shows "Old → New" on one line without the old sentence', () => {
    const out = html([ev('a', 'settled', at(15, 9)), ev('b', 'closed', at(16, 9))]);
    expect(out).toMatch(/Settled<\/span><svg[^>]*aria-label="changed to"/);
    expect(out).not.toContain('Status changed from');
    expect(out.match(/Current status/g)).toHaveLength(1);
  });

  it('more than 5 events: shows 5 plus "Show all (N)"', () => {
    const many = Array.from({ length: 8 }, (_, i) => ev(`e${i}`, i % 2 ? 'inReview' : 'open', at(1 + i, 10)));
    const out = html(many);
    expect(out).toContain('Show all (8)');
    expect(out.match(/<li /g)).toHaveLength(5);
  });

  it('shows note, author and Internal when present', () => {
    const out = html([ev('a', 'open', at(15, 9)), ev('b', 'inReview', at(16, 9), {
      note: 'Waiting for docs', internal: true, actor: { firstName: 'Ana', lastName: 'Ruiz' },
    })]);
    expect(out).toContain('Waiting for docs');
    expect(out).toContain('By Ana Ruiz');
    expect(out).toContain('Internal');
  });

  it('Current status goes on the newest event that has a status (default 1)', () => {
    const out = html([ev('a', 'open', at(15, 9)), ev('n', null, at(16, 9), { title: 'Internal note', internal: true })]);
    expect(out.match(/Current status/g)).toHaveLength(1);
    expect(out.indexOf('Internal note')).toBeLessThan(out.indexOf('Current status')); // note is newer, tag is on 'Open'
  });
});

describe('ClaimHistory: notes with HTML or scripts', () => {
  it('renders the note as plain text, never as HTML', () => {
    const evil = '<img src=x onerror=alert(1)><script>alert("x")</script><b>bold</b>';
    const markup = html([ev('n1', 'settled', at(16, 9), { note: evil, internal: true })]);
    expect(markup).toContain('&lt;script&gt;');
    expect(markup).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(markup).not.toContain('<script');
    expect(markup).not.toContain('<img');
    expect(markup).not.toContain('<b>bold');
  });
});

describe('ClaimHistory: Internal badge', () => {
  it('a status event with a note is tagged Internal even if the backend does not set internal (every note is internal)', () => {
    expect(html([ev('n2', 'settled', at(16, 9), { note: 'Paid', internal: false })])).toContain('Internal');
  });
});
