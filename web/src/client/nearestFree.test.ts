import { describe, expect, it, vi } from 'vitest';
import { findNearestFree, laterWorkingDays } from './nearestFree';

const days = [
  { date: '2026-12-02', working: true },
  { date: '2026-12-03', working: false },
  { date: '2026-12-04', working: true },
  { date: '2026-12-05', working: true },
];

describe('laterWorkingDays', () => {
  it('lists working days after the chosen one, in strip order', () => {
    expect(laterWorkingDays(days, '2026-12-02')).toEqual(['2026-12-04', '2026-12-05']);
    expect(laterWorkingDays(days, '2026-12-05')).toEqual([]);
  });
});

describe('findNearestFree', () => {
  it('asks day by day and stops at the first day with slots', async () => {
    const fetch = vi.fn(async (d: string) => (d === '2026-12-04' ? [] : [600]));
    expect(await findNearestFree(['2026-12-04', '2026-12-05', '2026-12-06'], fetch)).toBe('2026-12-05');
    expect(fetch.mock.calls.map((c) => c[0])).toEqual(['2026-12-04', '2026-12-05']);
  });

  it('returns null when no later day has slots', async () => {
    expect(await findNearestFree(['2026-12-04'], async () => [])).toBeNull();
    expect(await findNearestFree([], async () => [600])).toBeNull();
  });

  it('stops asking once cancelled', async () => {
    let cancelled = false;
    const fetch = vi.fn(async () => {
      cancelled = true;
      return [];
    });
    expect(await findNearestFree(['2026-12-04', '2026-12-05'], fetch, () => cancelled)).toBeNull();
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
