import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createDb, type Db } from '../src/db/db';
import { Repo } from '../src/db/repo';
import type { Booking } from '../../shared/types';

let db: Db;
let repo: Repo;

beforeAll(async () => {
  db = await createDb({ url: null, memory: true });
  repo = new Repo(db);
});
beforeEach(async () => {
  await repo.resetAll();
  await db.query(`INSERT INTO masters(name, does_male, active, sort_order) VALUES ('Мастер 1', false, true, 1), ('Мастер 2', true, true, 2)`);
});
afterAll(async () => {
  await db.close();
});

const newBooking = (over: Partial<Omit<Booking, 'id' | 'createdAt'>> = {}): Omit<Booking, 'id' | 'createdAt'> => ({
  masterId: 1,
  secondMasterId: null,
  date: '2026-12-05',
  startMin: 600,
  durationMin: 60,
  zones: ['face', 'armpits'],
  clientName: 'Анна',
  clientPhone: '79640119119',
  telegramId: null,
  source: 'client',
  status: 'active',
  forced: false,
  adminComment: null,
  ...over,
});

describe('Repo', () => {
  it('reads masters in camelCase and updates them', async () => {
    const ms = await repo.listMasters();
    expect(ms[1]).toEqual({ id: 2, name: 'Мастер 2', doesMale: true, active: true, sortOrder: 2 });
    const u = await repo.updateMaster(1, { name: 'Х', active: false });
    expect(u).toEqual({ id: 1, name: 'Х', doesMale: false, active: false, sortOrder: 1 });
  });

  it('round-trips shifts', async () => {
    await repo.upsertShift({ masterId: 1, date: '2026-12-05', startMin: 540, endMin: 1260 });
    await repo.upsertShift({ masterId: 1, date: '2026-12-05', startMin: 600, endMin: 1200 });
    expect(await repo.shiftsBetween('2026-12-01', '2026-12-31')).toEqual([
      { masterId: 1, date: '2026-12-05', startMin: 600, endMin: 1200 },
    ]);
    await repo.deleteShift(1, '2026-12-05');
    expect(await repo.shiftsBetween('2026-12-01', '2026-12-31')).toEqual([]);
  });

  it('replaceWeekShifts replaces only that week', async () => {
    await repo.upsertShift({ masterId: 1, date: '2026-11-30', startMin: 540, endMin: 1260 });
    await repo.upsertShift({ masterId: 1, date: '2026-12-02', startMin: 540, endMin: 1260 });
    await repo.upsertShift({ masterId: 1, date: '2026-12-07', startMin: 540, endMin: 1260 });
    await repo.replaceWeekShifts('2026-11-30', [{ masterId: 2, date: '2026-12-03', startMin: 600, endMin: 900 }]);
    const all = await repo.shiftsBetween('2026-11-01', '2026-12-31');
    expect(all.map((s) => `${s.masterId}:${s.date}`)).toEqual(['2:2026-12-03', '1:2026-12-07']);
  });

  it('round-trips bookings with zones array', async () => {
    const b = await repo.insertBooking(newBooking());
    expect(b.id).toBe(1);
    expect(typeof b.createdAt).toBe('string');
    expect(new Date(b.createdAt).toISOString()).toBe(b.createdAt);
    const { id, createdAt, ...rest } = b;
    expect(rest).toEqual(newBooking());
    expect(await repo.bookingById(b.id)).toEqual(b);
    expect(await repo.bookingById(99)).toBeNull();
    expect(await repo.bookingsOn('2026-12-05')).toEqual([b]);
    expect(await repo.bookingsBetween('2026-12-01', '2026-12-04')).toEqual([]);
  });

  it('bulk inserts shifts and bookings (in order, zones as jsonb); repo.tx rolls back', async () => {
    await repo.insertShifts([
      { masterId: 1, date: '2026-12-05', startMin: 540, endMin: 1260 },
      { masterId: 2, date: '2026-12-05', startMin: 600, endMin: 900 },
    ]);
    expect(await repo.shiftsBetween('2026-12-05', '2026-12-05')).toHaveLength(2);
    const list = Array.from({ length: 1201 }, (_, i) => newBooking({ startMin: i, clientName: `К${i}` }));
    const saved = await repo.insertBookings(list);
    expect(saved.map((b) => b.clientName)).toEqual(list.map((b) => b.clientName));
    expect(saved[3]).toMatchObject({ ...list[3], id: saved[0].id + 3 });
    expect(await repo.bookingById(saved[1200].id)).toMatchObject({ zones: ['face', 'armpits'], startMin: 1200 });
    await expect(
      repo.tx(async (t) => {
        await t.insertBookings([newBooking()]);
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect(await repo.bookingsOn('2026-12-05')).toHaveLength(1201);
  });

  it('updates bookings', async () => {
    const b = await repo.insertBooking(newBooking());
    const u = await repo.updateBooking(b.id, { status: 'cancelled_salon', zones: ['legs_upper'], adminComment: 'x', secondMasterId: 2 });
    expect(u).toEqual({ ...b, status: 'cancelled_salon', zones: ['legs_upper'], adminComment: 'x', secondMasterId: 2 });
  });

  it('bookingsByPhone returns only that phone', async () => {
    await repo.insertBooking(newBooking());
    await repo.insertBooking(newBooking({ clientPhone: '79990000000' }));
    const r = await repo.bookingsByPhone('79640119119');
    expect(r).toHaveLength(1);
    expect(r[0].clientPhone).toBe('79640119119');
  });

  it('dueReminders (with or without Telegram) and claimReminder', async () => {
    const a = await repo.insertBooking(newBooking({ telegramId: '5' }));
    const web = await repo.insertBooking(newBooking({ telegramId: null }));
    await repo.insertBooking(newBooking({ telegramId: '6', status: 'cancelled_client' }));
    await repo.insertBooking(newBooking({ telegramId: '7', date: '2026-12-06' }));
    expect((await repo.dueReminders('2026-12-05')).map((x) => x.id)).toEqual([a.id, web.id]);
    expect(await repo.claimReminder(a.id)).toBe(true);
    expect(await repo.claimReminder(a.id)).toBe(false);
    await repo.markReminded(web.id);
    expect(await repo.claimReminder(web.id)).toBe(false);
    expect(await repo.dueReminders('2026-12-05')).toEqual([]);
  });

  it('settings default and update', async () => {
    expect(await repo.getSettings()).toEqual({ tables: 4, devices: 4, openMin: 540, closeMin: 1260, adminPin: '1234', adminChatId: null });
    expect(await repo.updateSettings({ tables: 5, adminChatId: '42' })).toMatchObject({ tables: 5, adminChatId: '42', devices: 4 });
  });

  it('notifications: unread count and markSalonRead', async () => {
    await repo.addNotification({ recipient: 'salon', kind: 'new', text: 'a' });
    await repo.addNotification({ recipient: 'salon', kind: 'new', text: 'b' });
    await repo.addNotification({ recipient: 'client', clientPhone: '79640119119', kind: 'reminder', text: 'c' });
    expect(await repo.unreadSalonCount()).toBe(2);
    expect(await repo.notificationsForPhone('79640119119')).toHaveLength(1);
    expect((await repo.salonNotifications()).map((n) => n.text)).toEqual(['b', 'a']);
    await repo.markSalonRead();
    expect(await repo.unreadSalonCount()).toBe(0);
  });

  it('tx commits and rolls back using the tx db', async () => {
    await db.tx((t) => new Repo(t).insertBooking(newBooking()));
    expect(await repo.bookingsOn('2026-12-05')).toHaveLength(1);
    await expect(
      db.tx(async (t) => {
        await new Repo(t).insertBooking(newBooking({ date: '2026-12-06' }));
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect(await repo.bookingsOn('2026-12-06')).toEqual([]);
  });

  it('resetAll truncates and restores default settings', async () => {
    await repo.insertBooking(newBooking());
    await repo.updateSettings({ tables: 9 });
    await repo.resetAll();
    expect(await repo.listMasters()).toEqual([]);
    expect(await repo.bookingsOn('2026-12-05')).toEqual([]);
    expect((await repo.getSettings()).tables).toBe(4);
  });
});
