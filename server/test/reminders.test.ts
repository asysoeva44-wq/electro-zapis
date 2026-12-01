import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createDb, type Db } from '../src/db/db';
import { Repo } from '../src/db/repo';
import { Notifier } from '../src/services/notify';
import { runReminders } from '../src/services/reminders';
import type { Booking } from '../../shared/types';
import { FakeSender } from './helpers';

let db: Db;
let repo: Repo;
let sender: FakeSender;
let notifier: Notifier;

const raw = (over: Partial<Omit<Booking, 'id' | 'createdAt'>> = {}): Omit<Booking, 'id' | 'createdAt'> => ({
  masterId: 2,
  secondMasterId: null,
  date: '2026-12-06',
  startMin: 840,
  durationMin: 60,
  zones: ['face'],
  clientName: 'Анна',
  clientPhone: '+79640119119',
  telegramId: '555',
  source: 'client',
  status: 'active',
  forced: false,
  adminComment: null,
  ...over,
});

beforeAll(async () => {
  db = await createDb({ url: null, memory: true });
  repo = new Repo(db);
});
beforeEach(async () => {
  await repo.resetAll();
  await repo.insertMaster({ name: 'Мастер 1', doesMale: false, active: true, sortOrder: 1 });
  await repo.insertMaster({ name: 'Мастер 2', doesMale: true, active: true, sortOrder: 2 });
  sender = new FakeSender();
  notifier = new Notifier(repo, sender);
  await repo.insertBooking(raw());
  await repo.insertBooking(raw({ status: 'cancelled_client' }));
  await repo.insertBooking(raw({ date: '2026-12-07' }));
});
afterAll(async () => {
  await db.close();
});

describe('runReminders', () => {
  it('does nothing before 12:00 Moscow', async () => {
    await runReminders(repo, notifier, new Date('2026-12-05T08:59:00Z'));
    expect(sender.calls).toEqual([]);
  });

  it('at 12:00 Moscow reminds active bookings of tomorrow once', async () => {
    await runReminders(repo, notifier, new Date('2026-12-05T09:00:00Z'));
    expect(sender.calls).toEqual([{ chatId: '555', text: '⏰ Напоминаем: завтра в 14:00 вы записаны к Мастер 2.' }]);
    const rows = await db.query<{ kind: string; recipient: string }>('SELECT kind, recipient FROM notifications');
    expect(rows).toEqual([{ kind: 'reminder', recipient: 'client' }]);

    await runReminders(repo, notifier, new Date('2026-12-05T10:00:00Z'));
    expect(sender.calls).toHaveLength(1);
  });
});
