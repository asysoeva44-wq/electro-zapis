import { describe, expect, test } from 'vitest';
import {
  checkSlot,
  freeSlots,
  masterBusyMinutes,
  pickSecondMaster,
  tableLoad,
  type DayContext,
} from './availability';
import type { Booking, Master, Settings, Shift } from './types';

const DATE = '2026-12-01';

const MASTERS: Master[] = [1, 2, 3, 4, 5, 6].map((id) => ({
  id,
  name: id === 6 ? 'Патимат' : `Мастер ${id}`,
  doesMale: id === 2 || id === 4,
  active: true,
  sortOrder: id,
}));

const DEFAULT_SETTINGS: Settings = {
  tables: 4,
  devices: 4,
  openMin: 540,
  closeMin: 1260,
  adminPin: '1234',
  adminChatId: null,
};

let nextId = 1;
function bk(p: Partial<Booking> & { masterId: number; startMin: number; durationMin: number }, date = DATE): Booking {
  return {
    id: nextId++,
    secondMasterId: null,
    date,
    zones: ['legs_lower'],
    clientName: 'Анна',
    clientPhone: '+79640119119',
    telegramId: null,
    source: 'client',
    status: 'active',
    forced: false,
    adminComment: null,
    createdAt: '2026-11-30T10:00:00Z',
    ...p,
  };
}

function ctx(o: {
  date?: string;
  shifts?: Shift[];
  bookings?: Booking[];
  settings?: Partial<Settings>;
  masters?: Master[];
} = {}): DayContext {
  const date = o.date ?? DATE;
  return {
    date,
    masters: o.masters ?? MASTERS,
    shifts: o.shifts ?? MASTERS.map((m) => ({ masterId: m.id, date, startMin: 540, endMin: 1260 })),
    bookings: o.bookings ?? [],
    settings: { ...DEFAULT_SETTINGS, ...o.settings },
  };
}

const codes = (r: ReturnType<typeof checkSlot>) => (r.ok ? [] : r.violations.map((v) => v.code));

describe('availability', () => {
  test('free day: slots from 9:00 to 20:00 for 60 min', () => {
    const s = freeSlots(ctx(), { masterId: 1, durationMin: 60, fourHands: false });
    expect(s[0]).toBe(540);
    expect(s.at(-1)).toBe(1200);
    expect(s).toHaveLength(23);
  });

  test('booking ending exactly at shift end allowed, overrun rejected', () => {
    expect(checkSlot(ctx(), { masterId: 1, startMin: 1200, durationMin: 60, fourHands: false }).ok).toBe(true);
    const r = checkSlot(ctx(), { masterId: 1, startMin: 1230, durationMin: 60, fourHands: false });
    expect(r.ok).toBe(false);
    expect(codes(r)).toContain('master_off_shift');
    expect(codes(r)).toContain('outside_hours');
  });

  test('master off shift → master_off_shift', () => {
    const shifts = MASTERS.filter((m) => m.id !== 1).map((m) => ({ masterId: m.id, date: DATE, startMin: 540, endMin: 1260 }));
    const r = checkSlot(ctx({ shifts }), { masterId: 1, startMin: 720, durationMin: 60, fourHands: false });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.violations).toEqual([{ code: 'master_off_shift', masterId: 1, message: 'Мастер 1 не на смене' }]);
    expect(freeSlots(ctx({ shifts }), { masterId: 1, durationMin: 60, fourHands: false })).toEqual([]);

    // partial shift: 9–15 covers 14:00–15:00 but not 14:30–15:30
    const half = [{ masterId: 1, date: DATE, startMin: 540, endMin: 900 }];
    expect(checkSlot(ctx({ shifts: half }), { masterId: 1, startMin: 840, durationMin: 60, fourHands: false }).ok).toBe(true);
    expect(codes(checkSlot(ctx({ shifts: half }), { masterId: 1, startMin: 870, durationMin: 60, fourHands: false }))).toEqual([
      'master_off_shift',
    ]);

    // shift of another date doesn't count
    const otherDay = [{ masterId: 1, date: '2026-12-02', startMin: 540, endMin: 1260 }];
    expect(codes(checkSlot(ctx({ shifts: otherDay }), { masterId: 1, startMin: 720, durationMin: 60, fourHands: false }))).toEqual([
      'master_off_shift',
    ]);
  });

  test('overlapping own booking → master_busy; cancelled booking ignored', () => {
    const bookings = [bk({ masterId: 1, startMin: 720, durationMin: 90 })];
    const r = checkSlot(ctx({ bookings }), { masterId: 1, startMin: 780, durationMin: 60, fourHands: false });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.violations).toEqual([{ code: 'master_busy', masterId: 1, message: 'У Мастер 1 уже есть запись' }]);
    // adjacent booking (starts exactly when the existing one ends) is fine
    expect(checkSlot(ctx({ bookings }), { masterId: 1, startMin: 810, durationMin: 60, fourHands: false }).ok).toBe(true);
    // ends exactly when existing one starts
    expect(checkSlot(ctx({ bookings }), { masterId: 1, startMin: 660, durationMin: 60, fourHands: false }).ok).toBe(true);

    const cancelled = [
      bk({ masterId: 1, startMin: 720, durationMin: 90, status: 'cancelled_client' }),
      bk({ masterId: 1, startMin: 720, durationMin: 90, status: 'cancelled_salon' }),
    ];
    expect(checkSlot(ctx({ bookings: cancelled }), { masterId: 1, startMin: 780, durationMin: 60, fourHands: false }).ok).toBe(true);

    // being the second master of a four-hands booking also makes you busy
    const asSecond = [bk({ masterId: 2, secondMasterId: 1, startMin: 720, durationMin: 60 })];
    expect(codes(checkSlot(ctx({ bookings: asSecond }), { masterId: 1, startMin: 720, durationMin: 30, fourHands: false }))).toEqual([
      'master_busy',
    ]);
  });

  test('4 tables busy → no_table even if master free', () => {
    const bookings = [2, 3, 4, 5].map((m) => bk({ masterId: m, startMin: 720, durationMin: 60 }));
    const r = checkSlot(ctx({ bookings, settings: { devices: 10 } }), { masterId: 1, startMin: 720, durationMin: 60, fourHands: false });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.violations).toEqual([{ code: 'no_table', message: 'Все 4 стола заняты' }]);
    // the message follows settings.tables
    const forced = [...bookings, bk({ masterId: 6, startMin: 720, durationMin: 60, forced: true })];
    const r5 = checkSlot(ctx({ bookings: forced, settings: { tables: 5, devices: 10 } }), {
      masterId: 1, startMin: 720, durationMin: 60, fourHands: false,
    });
    expect(r5.ok).toBe(false);
    if (!r5.ok) expect(r5.violations[0].message).toBe('Все 5 столов заняты');
    // a slot partly overlapping busy tables is rejected too
    expect(codes(checkSlot(ctx({ bookings, settings: { devices: 10 } }), { masterId: 1, startMin: 690, durationMin: 60, fourHands: false }))).toEqual([
      'no_table',
    ]);
    // after they end → free
    expect(checkSlot(ctx({ bookings }), { masterId: 1, startMin: 780, durationMin: 60, fourHands: false }).ok).toBe(true);
  });

  test('devices: 3 normal + 1 four-hands = 5 devices > 4 → no_device for new booking; settings.devices=6 → ok', () => {
    const bookings = [
      bk({ masterId: 2, startMin: 720, durationMin: 60 }),
      bk({ masterId: 3, startMin: 720, durationMin: 60 }),
      bk({ masterId: 4, startMin: 720, durationMin: 60 }),
      bk({ masterId: 5, secondMasterId: 6, startMin: 720, durationMin: 60, forced: true }),
    ];
    const req = { masterId: 1, startMin: 720, durationMin: 60, fourHands: false };
    const r = checkSlot(ctx({ bookings, settings: { tables: 5 } }), req);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.violations).toEqual([{ code: 'no_device', message: 'Не хватает аппаратов' }]);
    expect(checkSlot(ctx({ bookings, settings: { tables: 5, devices: 6 } }), req).ok).toBe(true);
  });

  test('four hands picks least-loaded free master, tie by sortOrder', () => {
    const bookings = [
      bk({ masterId: 2, startMin: 540, durationMin: 120 }),
      bk({ masterId: 3, startMin: 540, durationMin: 60 }),
      bk({ masterId: 4, startMin: 720, durationMin: 60 }), // busy at the requested time
    ];
    const c = ctx({ bookings });
    // 5 and 6 both have 0 busy minutes → lowest sortOrder (5)
    expect(pickSecondMaster(c, 1, 720, 60)).toBe(5);
    const r = checkSlot(c, { masterId: 1, startMin: 720, durationMin: 60, fourHands: true });
    expect(r).toEqual({ ok: true, secondMasterId: 5 });

    // Патимат has a lower sortOrder → she wins the tie
    const masters = MASTERS.map((m) => (m.id === 6 ? { ...m, sortOrder: 0 } : m));
    expect(pickSecondMaster(ctx({ bookings, masters }), 1, 720, 60)).toBe(6);

    // load beats sortOrder: give 5 and 6 bookings → 3 (60 min) is least loaded among free ones
    const more = [...bookings, bk({ masterId: 5, startMin: 900, durationMin: 90 }), bk({ masterId: 6, startMin: 900, durationMin: 120 })];
    expect(pickSecondMaster(ctx({ bookings: more }), 1, 720, 60)).toBe(3);
    expect(masterBusyMinutes(ctx({ bookings: more }), 2)).toBe(120);

    // inactive masters are never picked
    const inactive = MASTERS.map((m) => (m.id === 5 ? { ...m, active: false } : m));
    expect(pickSecondMaster(ctx({ bookings, masters: inactive }), 1, 720, 60)).toBe(6);

    // a four-hands booking occupies 1 table and 2 devices
    const fh = [bk({ masterId: 1, secondMasterId: 5, startMin: 720, durationMin: 60 })];
    expect(tableLoad(ctx({ bookings: fh }))).toBe(Math.round((60 / (4 * 720)) * 100));
    const three = [...fh, bk({ masterId: 2, startMin: 720, durationMin: 60 }), bk({ masterId: 3, startMin: 720, durationMin: 60 })];
    // 3 tables + 4 devices used → a normal booking lacks a device but a table is free
    expect(codes(checkSlot(ctx({ bookings: three }), { masterId: 4, startMin: 720, durationMin: 60, fourHands: false }))).toEqual([
      'no_device',
    ]);
  });

  test('four hands with nobody else on shift → no_second_master', () => {
    const shifts = [{ masterId: 1, date: DATE, startMin: 540, endMin: 1260 }];
    const c = ctx({ shifts });
    expect(pickSecondMaster(c, 1, 720, 60)).toBeNull();
    const r = checkSlot(c, { masterId: 1, startMin: 720, durationMin: 60, fourHands: true });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.secondMasterId).toBeNull();
    expect(r.violations).toEqual([{ code: 'no_second_master', message: 'Нет свободного второго мастера' }]);
    expect(freeSlots(c, { masterId: 1, durationMin: 60, fourHands: true })).toEqual([]);
    // without four hands the same slot is fine
    expect(checkSlot(c, { masterId: 1, startMin: 720, durationMin: 60, fourHands: false }).ok).toBe(true);
  });

  test('admin-given second master is checked instead of picked', () => {
    const shifts = [
      { masterId: 1, date: DATE, startMin: 540, endMin: 1260 },
      { masterId: 2, date: DATE, startMin: 540, endMin: 1260 },
    ];
    const bookings = [bk({ masterId: 2, startMin: 720, durationMin: 60 })];
    const c = ctx({ shifts, bookings });
    const r = checkSlot(c, { masterId: 1, startMin: 720, durationMin: 60, fourHands: true, secondMasterId: 3 });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.secondMasterId).toBe(3);
    expect(r.violations).toEqual([{ code: 'second_off_shift', masterId: 3, message: 'Мастер 3 не на смене' }]);
    const r2 = checkSlot(c, { masterId: 1, startMin: 720, durationMin: 60, fourHands: true, secondMasterId: 2 });
    expect(r2.ok).toBe(false);
    if (!r2.ok) expect(r2.violations).toEqual([{ code: 'second_busy', masterId: 2, message: 'У Мастер 2 уже есть запись' }]);
    expect(checkSlot(c, { masterId: 1, startMin: 780, durationMin: 60, fourHands: true, secondMasterId: 2 })).toEqual({
      ok: true,
      secondMasterId: 2,
    });
  });

  test('all violations are reported together', () => {
    const shifts: Shift[] = [];
    const bookings = [2, 3, 4, 5].map((m) => bk({ masterId: m, startMin: 720, durationMin: 60 }));
    const r = checkSlot(ctx({ shifts, bookings }), { masterId: 1, startMin: 720, durationMin: 60, fourHands: true });
    expect(codes(r).sort()).toEqual(['master_off_shift', 'no_device', 'no_second_master', 'no_table']);
  });

  test('invalid duration fails closed', () => {
    for (const durationMin of [0, -30, 45, 1]) {
      const r = checkSlot(ctx(), { masterId: 1, startMin: 720, durationMin, fourHands: false });
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.violations).toEqual([{ code: 'outside_hours', message: 'Недопустимая длительность' }]);
    }
    expect(freeSlots(ctx(), { masterId: 1, durationMin: 45, fourHands: false })).toEqual([]);
  });

  test('outside salon hours → outside_hours', () => {
    const shifts = [{ masterId: 1, date: DATE, startMin: 480, endMin: 1320 }];
    const r = checkSlot(ctx({ shifts }), { masterId: 1, startMin: 510, durationMin: 60, fourHands: false });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.violations).toEqual([{ code: 'outside_hours', message: 'Вне часов работы салона' }]);
    expect(codes(checkSlot(ctx({ shifts }), { masterId: 1, startMin: 1230, durationMin: 60, fourHands: false }))).toEqual([
      'outside_hours',
    ]);
    // freeSlots never offers starts outside salon hours even if the shift is wider
    const s = freeSlots(ctx({ shifts }), { masterId: 1, durationMin: 60, fourHands: false });
    expect(s[0]).toBe(540);
    expect(s.at(-1)).toBe(1200);
  });

  test('today: past slots hidden using Moscow now', () => {
    const s = freeSlots(ctx({ date: '2026-12-02' }), { masterId: 1, durationMin: 60, fourHands: false }, { date: '2026-12-02', minutes: 700 });
    expect(s[0]).toBe(720);
    // slot starting exactly now is still bookable
    expect(checkSlot(ctx(), { masterId: 1, startMin: 720, durationMin: 60, fourHands: false }, { date: DATE, minutes: 720 }).ok).toBe(true);
    const r = checkSlot(ctx(), { masterId: 1, startMin: 690, durationMin: 60, fourHands: false }, { date: DATE, minutes: 700 });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.violations).toEqual([{ code: 'in_past', message: 'Это время уже прошло' }]);
    // a day already over entirely, a future day entirely open
    expect(freeSlots(ctx(), { masterId: 1, durationMin: 60, fourHands: false }, { date: '2026-12-02', minutes: 0 })).toEqual([]);
    expect(freeSlots(ctx(), { masterId: 1, durationMin: 60, fourHands: false }, { date: '2026-11-30', minutes: 1000 })).toHaveLength(23);
  });

  test('excludeBookingId lets admin re-check a booking against itself', () => {
    const own = bk({ masterId: 1, secondMasterId: 2, startMin: 720, durationMin: 60 });
    const others = [3, 4, 5].map((m) => bk({ masterId: m, startMin: 720, durationMin: 60 }));
    const c = ctx({ bookings: [own, ...others], settings: { devices: 5 } });
    const req = { masterId: 1, startMin: 720, durationMin: 60, fourHands: true, secondMasterId: 2 };
    expect(codes(checkSlot(c, req)).sort()).toEqual(['master_busy', 'no_device', 'no_table', 'second_busy']);
    expect(checkSlot(c, { ...req, excludeBookingId: own.id })).toEqual({ ok: true, secondMasterId: 2 });
    // picking a second master also ignores the excluded booking
    expect(checkSlot(c, { masterId: 1, startMin: 720, durationMin: 60, fourHands: true, excludeBookingId: own.id })).toEqual({
      ok: true,
      secondMasterId: 2,
    });
  });

  test('tableLoad: four 3h bookings on 4 tables × 12h = 25; cancelled ignored', () => {
    const bookings = [
      ...[1, 2, 3, 4].map((m) => bk({ masterId: m, startMin: 540, durationMin: 180 })),
      bk({ masterId: 5, startMin: 540, durationMin: 240, status: 'cancelled_salon' }),
      bk({ masterId: 6, startMin: 540, durationMin: 240 }, '2026-12-02'), // other day
    ];
    expect(tableLoad(ctx({ bookings }))).toBe(25);
    expect(tableLoad(ctx())).toBe(0);
    // may exceed 100 with forced overbooking
    const lots = [1, 2, 3, 4, 5, 6].map((m) => bk({ masterId: m, startMin: 540, durationMin: 720, forced: true }));
    expect(tableLoad(ctx({ bookings: lots }))).toBe(150);
    expect(masterBusyMinutes(ctx({ bookings }), 1)).toBe(180);
    expect(masterBusyMinutes(ctx({ bookings }), 5)).toBe(0);
  });
});
