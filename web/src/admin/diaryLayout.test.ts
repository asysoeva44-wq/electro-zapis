import { describe, expect, it } from 'vitest';
import type { Booking, Master, Shift } from '../../../shared/types';
import type { AdminDay } from '../api';
import { diaryLayout, PX_PER_MIN, warningLine } from './diaryLayout';

const DATE = '2026-12-07';
const OPEN = 9 * 60;
const CLOSE = 21 * 60;

const master = (id: number, sortOrder = id): Master => ({ id, name: `Мастер ${id}`, doesMale: false, active: true, sortOrder });
const shift = (masterId: number, startMin = OPEN, endMin = CLOSE): Shift => ({ masterId, date: DATE, startMin, endMin });
let nextId = 1;
const booking = (p: Partial<Booking> & { masterId: number; startMin: number; durationMin: number }): Booking => ({
  id: nextId++,
  secondMasterId: null,
  date: DATE,
  zones: ['face'],
  clientName: 'Анна',
  clientPhone: '+79640119119',
  telegramId: null,
  source: 'client',
  status: 'active',
  forced: false,
  adminComment: null,
  createdAt: '2026-12-01T10:00:00Z',
  ...p,
});
const day = (p: Partial<AdminDay>): AdminDay => ({
  date: DATE,
  masters: [],
  shifts: [],
  bookings: [],
  load: 0,
  replacementIds: [],
  replacementCount: 0,
  warnings: [],
  unread: 0,
  ...p,
});

describe('diaryLayout', () => {
  it('uses 1 min = 1.2px: 10:00–11:00 with open 9:00 → top 72, height 72', () => {
    const b = booking({ masterId: 1, startMin: 600, durationMin: 60 });
    const { columns } = diaryLayout(day({ masters: [master(1)], shifts: [shift(1)], bookings: [b] }), OPEN, CLOSE);
    expect(PX_PER_MIN).toBe(1.2);
    expect(columns).toHaveLength(1);
    expect(columns[0].blocks).toEqual([{ booking: b, top: 72, height: 72, role: 'primary', alert: null }]);
  });

  it('four-hands booking yields blocks in both columns with roles', () => {
    const b = booking({ masterId: 1, secondMasterId: 2, startMin: 660, durationMin: 90 });
    const { columns } = diaryLayout(
      day({ masters: [master(1), master(2)], shifts: [shift(1), shift(2)], bookings: [b] }),
      OPEN,
      CLOSE,
    );
    expect(columns.map((c) => c.master.id)).toEqual([1, 2]);
    expect(columns[0].blocks.map((x) => [x.booking.id, x.role])).toEqual([[b.id, 'primary']]);
    expect(columns[1].blocks.map((x) => [x.booking.id, x.role])).toEqual([[b.id, 'second']]);
    expect(columns[1].blocks[0].top).toBe(144);
    expect(columns[1].blocks[0].height).toBe(108);
  });

  it('omits a master without shift and without bookings; keeps one with bookings but no shift', () => {
    const b = booking({ masterId: 3, startMin: 600, durationMin: 60 });
    const { columns } = diaryLayout(
      day({ masters: [master(1), master(2), master(3)], shifts: [shift(1)], bookings: [b] }),
      OPEN,
      CLOSE,
    );
    expect(columns.map((c) => c.master.id)).toEqual([1, 3]);
    expect(columns[1].shift).toBeNull();
    expect(columns[1].free).toEqual([]);
  });

  it('ignores cancelled bookings (no block, no column of their own)', () => {
    const b = booking({ masterId: 2, startMin: 600, durationMin: 60, status: 'cancelled_salon' });
    const { columns } = diaryLayout(day({ masters: [master(1), master(2)], shifts: [shift(1)], bookings: [b] }), OPEN, CLOSE);
    expect(columns.map((c) => c.master.id)).toEqual([1]);
  });

  it('computes free gaps inside the shift around bookings (both roles)', () => {
    const a = booking({ masterId: 1, startMin: 600, durationMin: 60 }); // 10–11
    const b = booking({ masterId: 2, secondMasterId: 1, startMin: 720, durationMin: 120 }); // 12–14, master 1 second
    const { columns } = diaryLayout(
      day({ masters: [master(1), master(2)], shifts: [shift(1, 540, 900), shift(2)], bookings: [a, b] }),
      OPEN,
      CLOSE,
    );
    expect(columns[0].free).toEqual([
      { startMin: 540, endMin: 600 },
      { startMin: 660, endMin: 720 },
      { startMin: 840, endMin: 900 },
    ]);
  });

  it('sorts columns by sortOrder and blocks by start; marks forced and replacement', () => {
    const late = booking({ masterId: 1, startMin: 900, durationMin: 60, forced: true });
    const early = booking({ masterId: 1, startMin: 540, durationMin: 30 });
    const off = booking({ masterId: 2, startMin: 600, durationMin: 60, forced: true });
    const { columns } = diaryLayout(
      day({
        masters: [master(1, 5), master(2, 1)],
        shifts: [shift(1)],
        bookings: [late, early, off],
        replacementIds: [off.id],
      }),
      OPEN,
      CLOSE,
    );
    expect(columns.map((c) => c.master.id)).toEqual([2, 1]);
    expect(columns[0].blocks[0].alert).toBe('replacement');
    expect(columns[1].blocks.map((x) => [x.booking.id, x.alert])).toEqual([
      [early.id, null],
      [late.id, 'forced'],
    ]);
  });
});

describe('warningLine', () => {
  const w = (startMin: number, endMin: number) => ({
    startMin,
    endMin,
    count: 5,
    limit: 4,
    text: `Столов не хватит: 5 мастеров на 4 стола, ${startMin}–${endMin}`,
  });
  it('shortens a single warning to its interval so it fits one line', () => {
    expect(warningLine([w(720, 900)])).toBe('Столов не хватит: 12:00–15:00');
  });
  it('folds several warnings into one line of intervals', () => {
    expect(warningLine([w(720, 900), w(1020, 1080)])).toBe('Столов не хватит: 12:00–15:00, 17:00–18:00');
  });
  it('falls back to the server text without repeating its prefix', () => {
    const bare = { text: 'Столов не хватит: 5 мастеров на 4 стола, 12:00–15:00' };
    expect(warningLine([bare, w(1020, 1080)])).toBe('Столов не хватит: 5 мастеров на 4 стола, 12:00–15:00, 17:00–18:00');
  });
});
