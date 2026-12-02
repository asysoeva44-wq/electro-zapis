import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb, type Db } from '../src/db/db';
import { Repo } from '../src/db/repo';
import { seedDemo, ensureSeeded } from '../src/db/seed';
import { checkSlot, freeSlots, tableLoad } from '../../shared/availability';
import { overstaffWarnings, weekDates } from '../../shared/schedule';
import { addDays, mondayOf } from '../../shared/time';

const TODAY = '2026-12-02';
let db: Db;
let repo: Repo;

beforeAll(async () => {
  db = await createDb({ url: null, memory: true });
  repo = new Repo(db);
  await repo.resetAll();
  await seedDemo(repo, TODAY);
});
afterAll(async () => {
  await db.close();
});

describe('seedDemo', () => {
  it('creates 6 masters, two doing male epilation', async () => {
    const ms = await repo.listMasters();
    expect(ms.map((m) => m.name)).toEqual(['Мастер 1', 'Мастер 2', 'Мастер 3', 'Мастер 4', 'Мастер 5', 'Патимат']);
    expect(ms.filter((m) => m.doesMale).map((m) => m.name)).toEqual(['Мастер 2', 'Мастер 4']);
  });

  it('every active booking is valid against its day', async () => {
    const masters = await repo.listMasters();
    const settings = await repo.getSettings();
    const to = addDays(TODAY, 13);
    const shifts = await repo.shiftsBetween(TODAY, to);
    const bookings = await repo.bookingsBetween(TODAY, to);
    const active = bookings.filter((b) => b.status === 'active');
    expect(active.length).toBeGreaterThanOrEqual(35);
    for (const b of active) {
      const ctx = { date: b.date, masters, shifts: shifts.filter((s) => s.date === b.date), bookings, settings };
      const r = checkSlot(ctx, {
        masterId: b.masterId,
        startMin: b.startMin,
        durationMin: b.durationMin,
        fourHands: b.secondMasterId !== null,
        secondMasterId: b.secondMasterId ?? undefined,
        excludeBookingId: b.id,
      });
      expect(r.ok, `booking ${b.id} ${b.date} ${b.startMin}`).toBe(true);
      if (b.zones.includes('male')) expect(masters.find((m) => m.id === b.masterId)!.doesMale).toBe(true);
      if (b.zones.includes('full_body')) expect(b.durationMin).toBeGreaterThanOrEqual(180);
    }
    expect(bookings.every((b) => b.date >= TODAY && b.date <= to)).toBe(true);
    expect(active.filter((b) => b.secondMasterId !== null)).toHaveLength(2);
    expect(bookings.filter((b) => b.status === 'cancelled_salon')).toHaveLength(1);
    expect(new Set(active.map((b) => b.clientPhone)).size).toBeGreaterThan(20);
    const loads = [...new Set(active.map((b) => b.date))].map((d) =>
      tableLoad({ date: d, masters, shifts, bookings, settings }),
    );
    expect(Math.max(...loads)).toBeGreaterThanOrEqual(40);
    expect(new Set(active.map((b) => b.source))).toEqual(new Set(['client', 'admin']));
    expect(Math.max(...loads)).toBeLessThanOrEqual(100);
  });

  it('leaves free 60-minute slots for clients', async () => {
    const masters = await repo.listMasters();
    const settings = await repo.getSettings();
    const to = addDays(TODAY, 13);
    const shifts = await repo.shiftsBetween(TODAY, to);
    const bookings = await repo.bookingsBetween(TODAY, to);
    let masterDays = 0;
    let withFree = 0;
    for (let i = 0; i < 14; i++) {
      const date = addDays(TODAY, i);
      const ctx = { date, masters, shifts: shifts.filter((s) => s.date === date), bookings, settings };
      const working = masters.filter((m) => ctx.shifts.some((s) => s.masterId === m.id));
      const free = working.map(
        (m) => freeSlots(ctx, { masterId: m.id, durationMin: 60, fourHands: false }).length,
      );
      masterDays += working.length;
      withFree += free.filter((n) => n >= 1).length;
      if (working.length >= 2) expect(free.filter((n) => n >= 3).length, date).toBeGreaterThanOrEqual(2);
    }
    expect(withFree / masterDays).toBeGreaterThanOrEqual(0.85);
  });

  it('leaves long and four-hands bookings bookable', async () => {
    const masters = await repo.listMasters();
    const settings = await repo.getSettings();
    const to = addDays(TODAY, 13);
    const shifts = await repo.shiftsBetween(TODAY, to);
    const bookings = await repo.bookingsBetween(TODAY, to);
    const now = { date: TODAY, minutes: 0 };
    const perMaster = new Map<number, { days: number; fourHands: number }>();
    for (let i = 0; i < 14; i++) {
      const date = addDays(TODAY, i);
      const ctx = { date, masters, shifts: shifts.filter((s) => s.date === date), bookings, settings };
      for (const m of masters.filter((x) => ctx.shifts.some((s) => s.masterId === x.id))) {
        const single = freeSlots(ctx, { masterId: m.id, durationMin: 120, fourHands: false }, now);
        expect(single.length, `${m.name} ${date}: free 2-hour window`).toBeGreaterThanOrEqual(1);
        const four = freeSlots(ctx, { masterId: m.id, durationMin: 120, fourHands: true }, now);
        const s = perMaster.get(m.id) ?? { days: 0, fourHands: 0 };
        perMaster.set(m.id, { days: s.days + 1, fourHands: s.fourHands + (four.length > 0 ? 1 : 0) });
      }
    }
    for (const m of masters) {
      const s = perMaster.get(m.id)!;
      expect(s.fourHands / s.days, `${m.name}: four-hands 120 days`).toBeGreaterThanOrEqual(0.7);
    }
  });

  it('still looks lived-in: 30–45% load with a mix of durations', async () => {
    const masters = await repo.listMasters();
    const settings = await repo.getSettings();
    const to = addDays(TODAY, 13);
    const shifts = await repo.shiftsBetween(TODAY, to);
    const bookings = await repo.bookingsBetween(TODAY, to);
    const loads = Array.from({ length: 14 }, (_, i) =>
      tableLoad({ date: addDays(TODAY, i), masters, shifts, bookings, settings }),
    );
    const avg = loads.reduce((a, b) => a + b, 0) / loads.length;
    expect(avg).toBeGreaterThanOrEqual(30);
    expect(avg).toBeLessThanOrEqual(45);
    const durations = new Set(bookings.filter((b) => b.status === 'active').map((b) => b.durationMin));
    for (const d of [30, 60, 90, 120, 180]) expect(durations.has(d), `duration ${d}`).toBe(true);
  });

  it('has exactly one overstaffed day per week for 3 weeks', async () => {
    const settings = await repo.getSettings();
    const monday = mondayOf(TODAY);
    const shifts = await repo.shiftsBetween(monday, addDays(monday, 20));
    for (let w = 0; w < 3; w++) {
      const days = weekDates(addDays(monday, w * 7)).filter(
        (d) => overstaffWarnings(d, shifts, settings).length > 0,
      );
      expect(days).toHaveLength(1);
    }
  });

  it('adds unread salon notifications', async () => {
    const ns = await repo.salonNotifications();
    expect(ns.length).toBeGreaterThanOrEqual(3);
    expect(ns.every((n) => n.kind === 'salon_new_booking' && n.text.startsWith('🆕 Новая запись:'))).toBe(true);
    expect(await repo.unreadSalonCount()).toBe(ns.length);
  });

  it('ensureSeeded does not duplicate', async () => {
    const before = (await repo.bookingsBetween(TODAY, addDays(TODAY, 13))).length;
    await ensureSeeded(repo, TODAY);
    await ensureSeeded(repo, TODAY);
    expect(await repo.listMasters()).toHaveLength(6);
    expect((await repo.bookingsBetween(TODAY, addDays(TODAY, 13))).length).toBe(before);
  });
});
