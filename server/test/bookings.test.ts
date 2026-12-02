import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDb, type Db } from '../src/db/db';
import { Repo } from '../src/db/repo';
import { Notifier } from '../src/services/notify';
import { BookingError, BookingService } from '../src/services/bookings';
import { withDateLock } from '../src/services/lock';
import type { Booking } from '../../shared/types';
import { FakeSender, clockAt } from './helpers';

const DATE = '2026-12-05'; // Saturday
const NOW = clockAt('2026-12-01T09:00:00Z'); // Tue 12:00 Moscow

let db: Db;
let repo: Repo;
let sender: FakeSender;
let service: BookingService;

beforeAll(async () => {
  db = await createDb({ url: null, memory: true });
  repo = new Repo(db);
});
beforeEach(async () => {
  await repo.resetAll();
  for (let i = 1; i <= 5; i++) {
    const m = await repo.insertMaster({ name: `Мастер ${i}`, doesMale: i === 2, active: true, sortOrder: i });
    await repo.upsertShift({ masterId: m.id, date: DATE, startMin: 540, endMin: 1260 });
  }
  sender = new FakeSender();
  service = new BookingService(repo, new Notifier(repo, sender), NOW);
});
afterAll(async () => {
  await db.close();
});

type CreateInput = Parameters<BookingService['create']>[0];
const input = (over: Partial<CreateInput> = {}): CreateInput => ({
  masterId: 2,
  date: DATE,
  startMin: 840,
  durationMin: 60,
  zones: ['armpits', 'arms'],
  fourHands: false,
  clientName: 'Анна',
  clientPhone: '8 (964) 011-91-19',
  telegramId: '555',
  source: 'client',
  ...over,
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
  telegramId: null,
  source: 'admin',
  status: 'active',
  forced: false,
  adminComment: null,
  ...over,
});

async function notifications() {
  return db.query<{ recipient: string; kind: string; text: string; client_phone: string | null }>(
    'SELECT recipient, kind, text, client_phone FROM notifications ORDER BY id',
  );
}

async function rejection(p: Promise<unknown>): Promise<BookingError> {
  try {
    await p;
  } catch (e) {
    expect(e).toBeInstanceOf(BookingError);
    return e as BookingError;
  }
  throw new Error('expected a rejection');
}

describe('BookingService.create', () => {
  it('client create saves a normalized phone, writes client + salon notifications and messages Telegram', async () => {
    const b = await service.create(input());
    expect(b).toMatchObject({ masterId: 2, clientPhone: '+79640119119', status: 'active', forced: false, source: 'client' });
    const ns = await notifications();
    expect(ns.map((n) => [n.recipient, n.kind])).toEqual([
      ['client', 'booking_created'],
      ['salon', 'salon_new_booking'],
    ]);
    expect(ns[0].client_phone).toBe('+79640119119');
    expect(ns[0].text).toBe('✅ Вы записаны: сб, 5 дек, 14:00, Мастер 2. Зоны: подмышки, руки. Ждём вас: Земляной вал, 36с2.');
    expect(ns[1].text).toBe('🆕 Новая запись: Анна, сб 5 дек 14:00, Мастер 2');
    // no admin chat yet → only the client gets a Telegram message
    expect(sender.calls).toEqual([{ chatId: '555', text: ns[0].text }]);
  });

  it('sends salon messages to the admin chat read from settings', async () => {
    await repo.updateSettings({ adminChatId: '999' });
    await service.create(input({ zones: ['face'] }));
    expect(sender.calls.map((c) => c.chatId)).toEqual(['555', '999']);
    expect(sender.calls[0].text).toContain('Зоны: лицо.');
  });

  it('never throws when Telegram fails, the notification is still stored', async () => {
    sender.fail = true;
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    await expect(service.create(input())).resolves.toMatchObject({ status: 'active' });
    expect(err).toHaveBeenCalled();
    err.mockRestore();
    expect(await notifications()).toHaveLength(2);
  });

  it('two identical client creates at once: exactly one wins, the other gets slot_taken', async () => {
    const results = await Promise.allSettled([service.create(input()), service.create(input())]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const rejected = results.find((r) => r.status === 'rejected') as PromiseRejectedResult;
    expect(rejected.reason).toBeInstanceOf(BookingError);
    expect(rejected.reason.code).toBe('slot_taken');
    expect(rejected.reason.message).toBe('Это время только что заняли, выберите другое');
    expect(await repo.bookingsOn(DATE)).toHaveLength(1);
  });

  it('client create when all 4 tables are taken → slot_taken', async () => {
    for (const masterId of [1, 2, 3, 4]) await repo.insertBooking(raw({ masterId, startMin: 840 }));
    const e = await rejection(service.create(input({ masterId: 5 })));
    expect(e.code).toBe('slot_taken');
  });

  it('admin create in a full slot: validation with no_table, and force saves it as forced', async () => {
    for (const masterId of [1, 2, 3, 4]) await repo.insertBooking(raw({ masterId, startMin: 840 }));
    const e = await rejection(service.create(input({ masterId: 5, source: 'admin' })));
    expect(e.code).toBe('validation');
    expect(e.violations?.map((v) => v.code)).toContain('no_table');

    const b = await service.create(input({ masterId: 5, source: 'admin', force: true }));
    expect(b.forced).toBe(true);
    expect(b.source).toBe('admin');
    expect((await notifications()).map((n) => n.kind)).toEqual(['booking_created']);
  });

  it('admin create in a free slot is not forced even with force', async () => {
    const b = await service.create(input({ source: 'admin', force: true }));
    expect(b.forced).toBe(false);
  });

  it('client force is ignored', async () => {
    await repo.insertBooking(raw({ masterId: 2, startMin: 840 }));
    expect((await rejection(service.create(input({ force: true })))).code).toBe('slot_taken');
  });

  it('four hands picks a second master', async () => {
    const b = await service.create(input({ fourHands: true }));
    expect(b.secondMasterId).not.toBeNull();
    expect(b.secondMasterId).not.toBe(2);
  });

  it('rejects invalid input with validation', async () => {
    const cases: Partial<CreateInput>[] = [
      { zones: ['full_body'], durationMin: 60 },
      { durationMin: 45 },
      { zones: [] },
      { zones: ['male'], masterId: 1 },
      { clientPhone: '123' },
      { clientName: '  ' },
      { masterId: 99 },
      { date: '2026-12-15' }, // today + 14: beyond the client horizon
      { date: '2026-11-30' },
    ];
    for (const c of cases) {
      const e = await rejection(service.create(input(c)));
      expect(e.code, JSON.stringify(c)).toBe('validation');
    }
    expect((await rejection(service.create(input({ clientPhone: '123' })))).message).toBe(
      'Укажите корректный номер телефона',
    );
    expect((await rejection(service.create(input({ date: '2026-12-15' })))).message).toBe(
      'Дата вне доступного периода записи',
    );
  });

  it('rejects an inactive master for clients', async () => {
    await repo.updateMaster(2, { active: false });
    expect((await rejection(service.create(input()))).code).toBe('validation');
  });

  it('admin may book beyond the client horizon', async () => {
    await repo.upsertShift({ masterId: 2, date: '2026-12-20', startMin: 540, endMin: 1260 });
    const b = await service.create(input({ date: '2026-12-20', source: 'admin' }));
    expect(b.date).toBe('2026-12-20');
  });
});

describe('BookingService cancel', () => {
  it('cancelByClient accepts the same phone in another format and notifies the salon', async () => {
    const b = await service.create(input({ clientPhone: '+7 (964) 011-91-19' }));
    const c = await service.cancelByClient(b.id, '8 964 011 91 19');
    expect(c.status).toBe('cancelled_client');
    const ns = await notifications();
    expect(ns.at(-1)).toMatchObject({ recipient: 'salon', kind: 'salon_client_cancelled' });
    expect(ns.at(-1)!.text).toBe('🚫 Клиентка отменила: Анна, сб 5 дек 14:00, Мастер 2');
  });

  it('cancelByClient rejects a booking that already started', async () => {
    await repo.upsertShift({ masterId: 1, date: '2026-12-01', startMin: 540, endMin: 1260 });
    const b = await repo.insertBooking(raw({ date: '2026-12-01', startMin: 690, clientPhone: '+79640119119' }));
    const e = await rejection(service.cancelByClient(b.id, '+79640119119'));
    expect(e.code).toBe('validation');
    expect(e.message).toBe('Эту запись уже нельзя отменить');
    expect((await repo.bookingById(b.id))!.status).toBe('active');
  });

  it('cancelByClient with another phone → forbidden', async () => {
    const b = await service.create(input());
    expect((await rejection(service.cancelByClient(b.id, '+7 900 000-00-00'))).code).toBe('forbidden');
    expect((await repo.bookingById(b.id))!.status).toBe('active');
  });

  it('cancelBySalon notifies the client; second cancel and unknown id are rejected', async () => {
    const b = await service.create(input());
    const c = await service.cancelBySalon(b.id);
    expect(c.status).toBe('cancelled_salon');
    expect(sender.calls.at(-1)).toEqual({
      chatId: '555',
      text: '❌ Ваша запись на сб, 5 дек, 14:00 отменена салоном. Запишитесь на другое время.',
    });
    expect((await rejection(service.cancelBySalon(b.id))).code).toBe('validation');
    expect((await rejection(service.cancelBySalon(12345))).code).toBe('not_found');
    expect((await rejection(service.cancelByClient(12345, '+79640119119'))).code).toBe('not_found');
  });
});

describe('BookingService.reassign', () => {
  it('rejects a target master who does not do male epilation, or is inactive', async () => {
    const b = await service.create(input({ zones: ['male'] }));
    const e = await rejection(service.reassign(b.id, { masterId: 3 }));
    expect(e.code).toBe('validation');
    expect(e.message).toBe('Этот мастер не делает мужскую эпиляцию');
    const plain = await service.create(input({ startMin: 960 }));
    await repo.updateMaster(4, { active: false });
    expect((await rejection(service.reassign(plain.id, { masterId: 4 }))).code).toBe('validation');
    expect((await repo.bookingById(b.id))!.masterId).toBe(2);
  });

  it('moving the primary replaces a second master who is off shift', async () => {
    await repo.deleteShift(3, DATE);
    const b = await repo.insertBooking(raw({ masterId: 1, secondMasterId: 3, startMin: 840, telegramId: '555' }));
    const r = await service.reassign(b.id, { masterId: 2 });
    expect(r.masterId).toBe(2);
    expect([1, 4, 5]).toContain(r.secondMasterId); // any on-shift free master except the new primary
    expect(r.forced).toBe(false);
  });

  it('a cancelled booking cannot be reassigned and nobody is notified', async () => {
    const b = await service.create(input());
    await service.cancelBySalon(b.id);
    const before = sender.calls.length;
    expect((await rejection(service.reassign(b.id, { masterId: 3 }))).code).toBe('validation');
    expect(sender.calls.length).toBe(before);
  });

  it('moves to a free master and notifies the client', async () => {
    const b = await service.create(input());
    const r = await service.reassign(b.id, { masterId: 3 });
    expect(r.masterId).toBe(3);
    expect(sender.calls.at(-1)!.text).toBe('🔄 Ваш мастер заменён: теперь вас примет Мастер 3 (сб, 5 дек, 14:00).');
  });

  it('busy target → validation; force saves as forced', async () => {
    const b = await service.create(input());
    await repo.insertBooking(raw({ masterId: 3, startMin: 840 }));
    const e = await rejection(service.reassign(b.id, { masterId: 3 }));
    expect(e.code).toBe('validation');
    expect(e.violations?.map((v) => v.code)).toContain('master_busy');
    const r = await service.reassign(b.id, { masterId: 3, force: true });
    expect(r).toMatchObject({ masterId: 3, forced: true });
  });

  it('assigns a second master to a forced four-hands booking that has none', async () => {
    const b = await repo.insertBooking(raw({ masterId: 1, secondMasterId: null, startMin: 840, forced: true }));
    const r = await service.reassign(b.id, { secondMasterId: 3 });
    expect(r).toMatchObject({ masterId: 1, secondMasterId: 3, forced: false });
    expect((await repo.bookingById(b.id))!.secondMasterId).toBe(3);
  });

  it('changing only the second master does not notify the client', async () => {
    const b = await service.create(input({ fourHands: true }));
    const before = sender.calls.length;
    const other = [1, 3, 4, 5].find((id) => id !== b.secondMasterId)!;
    const r = await service.reassign(b.id, { secondMasterId: other });
    expect(r.secondMasterId).toBe(other);
    expect(sender.calls.length).toBe(before);
  });
});

describe('withDateLock', () => {
  it('serializes per date and releases after an error', async () => {
    const order: string[] = [];
    const a = withDateLock('d', async () => {
      await new Promise((r) => setTimeout(r, 20));
      order.push('a');
      throw new Error('boom');
    });
    const b = withDateLock('d', async () => {
      order.push('b');
      return 1;
    });
    await expect(a).rejects.toThrow('boom');
    await expect(b).resolves.toBe(1);
    expect(order).toEqual(['a', 'b']);
  });
});
