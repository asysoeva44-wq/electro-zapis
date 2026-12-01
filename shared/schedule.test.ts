import { describe, expect, it } from 'vitest';
import { copyWeekShifts, needsReplacement, overstaffText, overstaffWarnings, weekDates } from './schedule';
import type { Booking, Settings, Shift } from './types';

const settings: Settings = { tables: 4, devices: 4, openMin: 540, closeMin: 1260, adminPin: '1234', adminChatId: null };

const booking = (o: Partial<Booking> = {}): Booking => ({
  id: 1, masterId: 1, secondMasterId: null, date: '2026-12-01', startMin: 600, durationMin: 60,
  zones: ['face'], clientName: 'А', clientPhone: '+79640119119', telegramId: null,
  source: 'client', status: 'active', forced: false, adminComment: null, createdAt: '', ...o,
});

describe('weekDates', () => {
  it('returns 7 dates from monday', () => {
    const d = weekDates('2026-11-30');
    expect(d).toHaveLength(7);
    expect(d[0]).toBe('2026-11-30');
    expect(d[6]).toBe('2026-12-06');
  });
});

describe('copyWeekShifts', () => {
  it('moves week shifts +7 days and ignores others', () => {
    const shifts: Shift[] = [
      { masterId: 1, date: '2026-12-01', startMin: 540, endMin: 1260 },
      { masterId: 2, date: '2026-12-07', startMin: 540, endMin: 1260 },
      { masterId: 3, date: '2026-11-29', startMin: 540, endMin: 1260 },
    ];
    expect(copyWeekShifts(shifts, '2026-11-30')).toEqual([
      { masterId: 1, date: '2026-12-08', startMin: 540, endMin: 1260 },
    ]);
  });
});

describe('needsReplacement', () => {
  const shifts: Shift[] = [{ masterId: 1, date: '2026-12-01', startMin: 720, endMin: 1260 }];
  it('flags primary when shift does not cover booking', () => {
    expect(needsReplacement(booking(), shifts)).toEqual({ primary: true, second: false });
  });
  it('ok when covered, including end at shift end', () => {
    expect(needsReplacement(booking({ startMin: 1200 }), shifts)).toEqual({ primary: false, second: false });
  });
  it('flags second master without shift', () => {
    expect(needsReplacement(booking({ startMin: 720, secondMasterId: 2 }), shifts)).toEqual({ primary: false, second: true });
  });
  it('cancelled booking needs nothing', () => {
    expect(needsReplacement(booking({ status: 'cancelled_salon', secondMasterId: 2 }), shifts)).toEqual({ primary: false, second: false });
  });
});

describe('overstaffWarnings', () => {
  const sh = (masterId: number, startMin: number, endMin: number): Shift => ({ masterId, date: '2026-12-01', startMin, endMin });
  it('merges contiguous over-limit steps', () => {
    const shifts = [1, 2, 3, 4, 5].map((m) => sh(m, 720, 900));
    expect(overstaffWarnings('2026-12-01', shifts, settings)).toEqual([{ startMin: 720, endMin: 900, count: 5, limit: 4 }]);
  });
  it('reports max count in merged interval and uses min(tables, devices)', () => {
    const shifts = [sh(1, 540, 1260), sh(2, 540, 1260), sh(3, 600, 720), sh(4, 600, 660)];
    const s = { ...settings, tables: 4, devices: 2 };
    expect(overstaffWarnings('2026-12-01', shifts, s)).toEqual([{ startMin: 600, endMin: 720, count: 4, limit: 2 }]);
  });
  it('returns separate intervals and ignores other dates', () => {
    const shifts = [
      sh(1, 540, 1260), sh(2, 540, 1260),
      sh(3, 600, 660), sh(3, 780, 840),
      { masterId: 4, date: '2026-12-02', startMin: 600, endMin: 660 },
    ];
    const s = { ...settings, tables: 2 };
    expect(overstaffWarnings('2026-12-01', shifts, s)).toEqual([
      { startMin: 600, endMin: 660, count: 3, limit: 2 },
      { startMin: 780, endMin: 840, count: 3, limit: 2 },
    ]);
  });
  it('counts distinct masters only', () => {
    const shifts = [sh(1, 540, 1260), sh(1, 540, 1260)];
    expect(overstaffWarnings('2026-12-01', shifts, { ...settings, tables: 1 })).toEqual([]);
  });
});

describe('overstaffText', () => {
  it('formats with Russian plurals', () => {
    expect(overstaffText({ startMin: 720, endMin: 900, count: 5, limit: 4 })).toBe('Столов не хватит: 5 мастеров на 4 стола, 12:00–15:00');
    expect(overstaffText({ startMin: 600, endMin: 660, count: 2, limit: 1 })).toBe('Столов не хватит: 2 мастера на 1 стол, 10:00–11:00');
    expect(overstaffText({ startMin: 600, endMin: 660, count: 21, limit: 5 })).toBe('Столов не хватит: 21 мастер на 5 столов, 10:00–11:00');
    expect(overstaffText({ startMin: 600, endMin: 660, count: 12, limit: 11 })).toBe('Столов не хватит: 12 мастеров на 11 столов, 10:00–11:00');
  });
});
