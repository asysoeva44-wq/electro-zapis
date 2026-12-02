import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createDb, type Db } from '../src/db/db';
import { Repo } from '../src/db/repo';
import { Notifier } from '../src/services/notify';
import { BookingService } from '../src/services/bookings';
import { ScheduleService } from '../src/services/schedule';
import type { Booking } from '../../shared/types';
import { FakeSender, clockAt } from './helpers';

const DATE = '2026-12-05'; // Saturday
const NOW = clockAt('2026-12-01T09:00:00Z');

let db: Db;
let repo: Repo;
let sender: FakeSender;
let bookings: BookingService;
let schedule: ScheduleService;

beforeAll(async () => {
  db = await createDb({ url: null, memory: true });
  repo = new Repo(db);
});
beforeEach(async () => {
  await repo.resetAll();
  for (let i = 1; i <= 4; i++) {
    const m = await repo.insertMaster({ name: `Мастер ${i}`, doesMale: false, active: true, sortOrder: i });
    await repo.upsertShift({ masterId: m.id, date: DATE, startMin: 540, endMin: 1260 });
  }
  sender = new FakeSender();
  bookings = new BookingService(repo, new Notifier(repo, sender), NOW);
  schedule = new ScheduleService(repo, bookings);
});
afterAll(async () => {
  await db.close();
});

const raw = (over: Partial<Omit<Booking, 'id' | 'createdAt'>> = {}): Omit<Booking, 'id' | 'createdAt'> => ({
  masterId: 1,
  secondMasterId: null,
  date: DATE,
  startMin: 600,
  durationMin: 60,
  zones: ['face'],
  clientName: 'Мария',
  clientPhone: '+79000000001',
  telegramId: '777',
  source: 'client',
  status: 'active',
  forced: false,
  adminComment: null,
  ...over,
});

describe('ScheduleService.setShift', () => {
  it('day off with 2 bookings: both affected, shift row gone, bookings still active', async () => {
    const a = await repo.insertBooking(raw({ startMin: 600 }));
    const b = await repo.insertBooking(raw({ startMin: 720 }));
    await repo.insertBooking(raw({ masterId: 2, startMin: 600 }));
    const { affected } = await schedule.setShift(1, DATE, null);
    expect(affected.map((x) => x.id)).toEqual([a.id, b.id]);
    expect((await repo.shiftsBetween(DATE, DATE)).some((s) => s.masterId === 1)).toBe(false);
    expect((await repo.bookingsOn(DATE)).every((x) => x.status === 'active')).toBe(true);
  });

  it('shortened shift: only bookings outside it are affected', async () => {
    await repo.insertBooking(raw({ startMin: 600 }));
    const late = await repo.insertBooking(raw({ startMin: 960 }));
    const { affected } = await schedule.setShift(1, DATE, { startMin: 540, endMin: 900 });
    expect(affected.map((x) => x.id)).toEqual([late.id]);
    expect(await repo.shiftsBetween(DATE, DATE)).toContainEqual({ masterId: 1, date: DATE, startMin: 540, endMin: 900 });
  });

  it('second master loses the shift → a new second is picked, booking not affected, client not notified', async () => {
    const b = await repo.insertBooking(raw({ secondMasterId: 2 }));
    const { affected } = await schedule.setShift(2, DATE, null);
    expect(affected).toEqual([]);
    const after = (await repo.bookingById(b.id))!;
    expect([3, 4]).toContain(after.secondMasterId);
    expect(after.masterId).toBe(1);
    expect(sender.calls).toEqual([]);
  });

  it('second master loses the shift and nobody is free → affected', async () => {
    const b = await repo.insertBooking(raw({ secondMasterId: 2 }));
    await repo.insertBooking(raw({ masterId: 3, telegramId: null }));
    await repo.insertBooking(raw({ masterId: 4, telegramId: null, startMin: 630 }));
    const { affected } = await schedule.setShift(2, DATE, null);
    expect(affected.map((x) => x.id)).toEqual([b.id]);
    expect((await repo.bookingById(b.id))!.secondMasterId).toBe(2);
  });
});

describe('ScheduleService.setShift and started bookings', () => {
  it('affected skips bookings that already started', async () => {
    const today = '2026-12-01'; // NOW is 12:00 Moscow on this day
    await repo.upsertShift({ masterId: 1, date: today, startMin: 540, endMin: 1260 });
    await repo.insertBooking(raw({ date: today, startMin: 600 }));
    const later = await repo.insertBooking(raw({ date: today, startMin: 780 }));
    const { affected } = await schedule.setShift(1, today, null);
    expect(affected.map((x) => x.id)).toEqual([later.id]);
  });
});

describe('ScheduleService.copyWeek', () => {
  it('replaces next week and reports bookings that lost coverage', async () => {
    const monday = '2026-11-30';
    const nextSat = '2026-12-12';
    await repo.upsertShift({ masterId: 1, date: nextSat, startMin: 540, endMin: 1260 });
    await repo.upsertShift({ masterId: 2, date: nextSat, startMin: 540, endMin: 1260 });
    await repo.deleteShift(2, DATE); // this week Мастер 2 is off on Saturday
    const lost = await repo.insertBooking(raw({ masterId: 2, date: nextSat }));
    await repo.insertBooking(raw({ masterId: 1, date: nextSat }));
    const { affected } = await schedule.copyWeek(monday);
    expect(affected.map((x) => x.id)).toEqual([lost.id]);
    const next = await repo.shiftsBetween('2026-12-07', '2026-12-13');
    expect(next.map((s) => s.masterId).sort()).toEqual([1, 3, 4]);
    expect(next.every((s) => s.date === nextSat)).toBe(true);
  });
});

describe('ScheduleService.replacements and bulkReassign', () => {
  it('lists bookings needing replacement with free candidates', async () => {
    const b = await repo.insertBooking(raw({ startMin: 600 }));
    await repo.insertBooking(raw({ masterId: 3, startMin: 600 }));
    await schedule.setShift(1, DATE, null);
    const list = await schedule.replacements('2026-12-01');
    expect(list).toHaveLength(1);
    expect(list[0].booking.id).toBe(b.id);
    expect(list[0].candidates).toEqual([2, 4]);
  });

  it('both four-hands masters lose the shift: candidates exist and bulkReassign picks a new second', async () => {
    const b = await repo.insertBooking(raw({ secondMasterId: 2 }));
    await schedule.setShift(1, DATE, null);
    const { affected } = await schedule.setShift(2, DATE, null);
    expect(affected.map((x) => x.id)).toEqual([b.id]);
    const list = await schedule.replacements('2026-12-01');
    expect(list[0].candidates).toEqual([3, 4]);
    expect(await schedule.bulkReassign([b.id], 3)).toEqual({ moved: [b.id], skipped: [] });
    expect(await repo.bookingById(b.id)).toMatchObject({ masterId: 3, secondMasterId: 4, forced: false });
  });

  it('male-epilation bookings get only candidates who do it; bulkReassign skips the others', async () => {
    await repo.updateMaster(4, { doesMale: true });
    const b = await repo.insertBooking(raw({ zones: ['male'] }));
    await schedule.setShift(1, DATE, null);
    expect((await schedule.replacements('2026-12-01'))[0].candidates).toEqual([4]);
    expect(await schedule.bulkReassign([b.id], 3)).toEqual({ moved: [], skipped: [b.id] });
  });

  it('replacements skips bookings that already started', async () => {
    await repo.upsertShift({ masterId: 2, date: '2026-12-01', startMin: 540, endMin: 1260 });
    await repo.insertBooking(raw({ date: '2026-12-01', startMin: 600 })); // Мастер 1 has no shift that day
    const later = await repo.insertBooking(raw({ date: '2026-12-01', startMin: 780 }));
    expect((await schedule.replacements('2026-12-01')).map((r) => r.booking.id)).toEqual([later.id]);
  });

  it('bulkReassign moves where the target is free and skips where busy', async () => {
    const free = await repo.insertBooking(raw({ startMin: 600 }));
    const busy = await repo.insertBooking(raw({ startMin: 720 }));
    await repo.insertBooking(raw({ masterId: 3, startMin: 720, telegramId: null }));
    await schedule.setShift(1, DATE, null);
    const r = await schedule.bulkReassign([free.id, busy.id], 3);
    expect(r).toEqual({ moved: [free.id], skipped: [busy.id] });
    expect((await repo.bookingById(free.id))!.masterId).toBe(3);
    expect((await repo.bookingById(busy.id))!.masterId).toBe(1);
    expect(sender.calls).toEqual([
      { chatId: '777', text: '🔄 Ваш мастер заменён: теперь вас примет Мастер 3 (сб, 5 дек, 10:00).' },
    ]);
  });
});
