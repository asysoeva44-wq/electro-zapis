import { describe, expect, it } from 'vitest';
import { splitBookings } from './bookingLists';

const b = (id: number, date: string, startMin: number) => ({ id, date, startMin });
const now = { date: '2026-12-05', minutes: 600 };

describe('splitBookings', () => {
  it('upcoming soonest first, past newest first, regardless of input order', () => {
    const list = [
      b(1, '2026-12-01', 600),
      b(2, '2026-12-04', 540),
      b(3, '2026-12-04', 720),
      b(4, '2026-12-08', 600),
      b(5, '2026-12-05', 600), // starts exactly now -> upcoming
      b(6, '2026-12-05', 570),
    ];
    const { upcoming, past } = splitBookings(list, now);
    expect(upcoming.map((x) => x.id)).toEqual([5, 4]);
    expect(past.map((x) => x.id)).toEqual([6, 3, 2, 1]);
  });
});
