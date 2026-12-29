import { afterEach, describe, expect, it, vi } from 'vitest';
import { agentOptions, debounce, hasClaimFilters, matchesAgent, normalizeClaimId, parseClaimFilters, serializeClaimFilters, toApiParams } from './claims.logic';

const parse = (qs: string) => parseClaimFilters(new URLSearchParams(qs));

describe('parseClaimFilters', () => {
  it('reads every filter from the URL', () => {
    expect(parse('airline=AV&type=major_loss&status=open&q=HK-1234&from=2026-01-01&to=2026-01-31&page=3')).toEqual({
      page: 3, airline: 'AV', type: 'major_loss', status: 'open', q: 'HK-1234', from: '2026-01-01', to: '2026-01-31',
    });
  });

  it('empty URL gives { page: 1 }', () => {
    expect(parse('')).toEqual({ page: 1 });
  });

  it('ignores invalid values', () => {
    expect(parse('page=0&type=nope&status=OPEN&from=2026-02-30&to=hoy&airline=a b&q=%20%20')).toEqual({ page: 1 });
    expect(parse('page=-2')).toEqual({ page: 1 });
    expect(parse('page=1.5')).toEqual({ page: 1 });
    expect(parse('type=majorLoss')).toEqual({ page: 1 }); // backend id is not a URL id
  });

  it('keeps valid values next to invalid ones', () => {
    expect(parse('status=open&type=nope&page=abc')).toEqual({ page: 1, status: 'open' });
  });
});

describe('serializeClaimFilters', () => {
  it('is the inverse of parse and omits empty values and page=1', () => {
    expect(serializeClaimFilters({ page: 1 }).toString()).toBe('');
    const qs = 'airline=AV&type=major_loss&status=inReview&q=ABC&from=2026-01-01&to=2026-01-31&page=2';
    expect(serializeClaimFilters(parse(qs)).toString()).toBe(qs);
  });
});

describe('toApiParams', () => {
  const airlines = [{ id: 'uuid-av', code: 'AV' }];

  it('converts airline code -> airlineId and major_loss -> majorLoss', () => {
    expect(toApiParams({ page: 2, airline: 'av', type: 'major_loss', status: 'open', q: 'x' }, airlines)).toEqual({
      page: 2, pageSize: 20, status: 'open', type: 'majorLoss', q: 'x', airlineId: 'uuid-av',
    });
  });

  it('maps from/to to dateFrom/dateTo', () => {
    expect(toApiParams({ page: 1, from: '2026-01-01', to: '2026-01-31' })).toEqual({
      page: 1, pageSize: 20, dateFrom: '2026-01-01', dateTo: '2026-01-31',
    });
  });

  it('omits an unknown airline', () => {
    expect(toApiParams({ page: 1, airline: 'ZZ' }, airlines)).toEqual({ page: 1, pageSize: 20 });
  });
});

describe('agent filter', () => {
  it('agent = ana gives ?agent=ana, and is read back', () => {
    expect(serializeClaimFilters({ page: 1, agent: 'ana' }).toString()).toBe('agent=ana');
    expect(parse('agent=ana')).toEqual({ page: 1, agent: 'ana' });
  });

  it('combines with the status, in the URL and in the API params', () => {
    const qs = 'status=open&agent=unassigned';
    expect(serializeClaimFilters(parse(qs)).toString()).toBe(qs);
    expect(toApiParams(parse(qs))).toEqual({ page: 1, pageSize: 20, status: 'open', assignedTo: 'unassigned' });
  });

  it('ignores invalid values and counts as an active filter', () => {
    expect(parse('agent=a%20b')).toEqual({ page: 1 });
    expect(hasClaimFilters({ page: 1, agent: 'ana' })).toBe(true);
  });

  it('matchesAgent: a claim that does not say its agent never matches', () => {
    expect(matchesAgent({ assignedTo: { id: 'ana' } }, 'ana')).toBe(true);
    expect(matchesAgent({ assignedTo: { id: 'luis' } }, 'ana')).toBe(false);
    expect(matchesAgent({ assignedTo: null }, 'ana')).toBe(false);
    expect(matchesAgent({ assignedTo: null }, 'unassigned')).toBe(true);
    expect(matchesAgent({ assignedTo: { id: 'ana' } }, 'unassigned')).toBe(false);
    expect(matchesAgent({}, 'ana')).toBe(false);
    expect(matchesAgent({}, 'unassigned')).toBe(false);
  });

  it('agentOptions sorts by name, marks inactive agents and tells repeated names apart', () => {
    expect(agentOptions([
      { id: '1', name: 'Luis', email: 'luis@example.com', active: false },
      { id: '2', name: 'Ana', email: 'ana1@example.com', active: true },
      { id: '3', name: 'Ana', email: 'ana2@example.com', active: true },
      { id: '4', name: '', email: 'zoe@example.com', active: true },
    ])).toEqual([
      { id: '2', label: 'Ana (ana1@example.com)' }, { id: '3', label: 'Ana (ana2@example.com)' },
      { id: '1', label: 'Luis (inactive)' }, { id: '4', label: 'zoe@example.com' },
    ]);
  });
});

describe('normalizeClaimId', () => {
  it('uppercases and trims', () => {
    expect(normalizeClaimId('arts-000001')).toBe('ARTS-000001');
    expect(normalizeClaimId('  ARTS-000001  ')).toBe('ARTS-000001');
  });
  it('is applied to q read from the URL', () => {
    expect(parse('q=arts-000001')).toEqual({ page: 1, q: 'ARTS-000001' });
  });
});

describe('debounce', () => {
  afterEach(() => vi.useRealTimers());
  it('typing fast fires a single call with the last value', () => {
    vi.useFakeTimers();
    const fn = vi.fn();
    const d = debounce(fn, 300);
    d('a'); vi.advanceTimersByTime(100);
    d('ar'); vi.advanceTimersByTime(100);
    d('art'); vi.advanceTimersByTime(299);
    expect(fn).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(fn).toHaveBeenCalledTimes(1);
    expect(fn).toHaveBeenCalledWith('art');
  });
  it('cancel drops the pending call', () => {
    vi.useFakeTimers();
    const fn = vi.fn();
    const d = debounce(fn, 300);
    d('a'); d.cancel(); vi.advanceTimersByTime(500);
    expect(fn).not.toHaveBeenCalled();
  });
});

describe('hasClaimFilters', () => {
  it('treats a date range as an active filter', () => {
    expect(hasClaimFilters({ page: 1 })).toBe(false);
    expect(hasClaimFilters({ page: 1, from: '2026-01-01' })).toBe(true);
    expect(hasClaimFilters({ page: 1, to: '2026-01-31' })).toBe(true);
    expect(hasClaimFilters({ page: 2, status: 'open' })).toBe(true);
    expect(hasClaimFilters({ page: 1 }, true)).toBe(true);
  });
});

