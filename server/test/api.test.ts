import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb, type Db } from '../src/db/db';
import { Repo } from '../src/db/repo';
import { seedDemo } from '../src/db/seed';
import { createApp } from '../src/http/app';
import { Notifier } from '../src/services/notify';
import { BookingService } from '../src/services/bookings';
import { ScheduleService } from '../src/services/schedule';
import type { Booking } from '../../shared/types';
import { FakeSender, clockAt } from './helpers';

const TODAY = '2026-12-01'; // Tuesday
const SAT = '2026-12-05'; // Master 1 is off on Saturday
const THU = '2026-12-03';
const PIN = { 'x-admin-pin': '1234' };

let db: Db;
let repo: Repo;
let app: ReturnType<typeof createApp>;

beforeAll(async () => {
  db = await createDb({ url: null, memory: true });
  repo = new Repo(db);
  await seedDemo(repo, TODAY);
  const bookings = new BookingService(repo, new Notifier(repo, new FakeSender()), clockAt('2026-12-01T09:00:00Z'));
  const schedule = new ScheduleService(repo, bookings);
  app = createApp({
    repo,
    bookings,
    schedule,
    notifier: new Notifier(repo, null),
    verifyTelegram: (s) => (s === 'good' ? { userId: '777', firstName: 'Аня' } : null),
    webhook: (_req, res) => void res.json({ hooked: true }),
  });
});
afterAll(() => db.close());

const bookingBody = (over: object = {}) => ({
  masterId: 0,
  date: THU,
  startMin: 0,
  durationMin: 60,
  zones: ['armpits'],
  fourHands: false,
  clientName: 'Тест',
  clientPhone: '+7 900 111-22-33',
  ...over,
});

const raw = (over: Partial<Omit<Booking, 'id' | 'createdAt'>> = {}): Omit<Booking, 'id' | 'createdAt'> => ({
  masterId: 1,
  secondMasterId: null,
  date: TODAY,
  startMin: 600,
  durationMin: 60,
  zones: ['face'],
  clientName: 'Мария',
  clientPhone: '+79000000001',
  telegramId: null,
  source: 'admin',
  status: 'active',
  forced: true,
  adminComment: null,
  ...over,
});

describe('public API', () => {
  it('health and webhook', async () => {
    expect((await request(app).get('/api/health')).body).toEqual({ ok: true });
    expect((await request(app).post('/api/telegram/webhook').send({})).body).toEqual({ hooked: true });
  });

  it('/info lists 6 masters', async () => {
    const r = await request(app).get('/api/public/info').expect(200);
    expect(r.body.masters).toHaveLength(6);
    expect(r.body.horizonDays).toBe(14);
    expect(r.body.salon.address).toBe('Земляной вал, 36с2, Москва');
    expect(r.body.zones.length).toBe(10);
  });

  it('/days returns 14 entries matching the seed', async () => {
    const m1 = (await repo.listMasters())[0];
    const r = await request(app).get(`/api/public/days?masterId=${m1.id}`).expect(200);
    expect(r.body).toHaveLength(14);
    expect(r.body[0]).toEqual({ date: TODAY, working: true });
    expect(r.body[4]).toEqual({ date: SAT, working: false });
    await request(app).get('/api/public/days').expect(400);
  });

  it('/days: today is not working once the shift is over (Moscow time)', async () => {
    const masters = await repo.listMasters();
    const m1 = masters[0]; // Tue 09:00-21:00
    const patimat = masters[5]; // Tue 12:00-18:00
    const at = (iso: string) =>
      createApp({
        repo,
        bookings: new BookingService(repo, new Notifier(repo, null), clockAt(iso)),
        schedule: new ScheduleService(repo, new BookingService(repo, new Notifier(repo, null), clockAt(iso))),
        notifier: new Notifier(repo, null),
        verifyTelegram: () => null,
        webhook: (_req, res) => void res.json({}),
      });
    const days = async (a: ReturnType<typeof createApp>, id: number) =>
      (await request(a).get(`/api/public/days?masterId=${id}`).expect(200)).body as { date: string; working: boolean }[];
    // 17:30 Moscow: Патимат still has 30 minutes
    expect((await days(at('2026-12-01T14:30:00Z'), patimat.id))[0]).toEqual({ date: TODAY, working: true });
    // 17:31 Moscow rounds up to 18:00 = her shift end
    expect((await days(at('2026-12-01T14:31:00Z'), patimat.id))[0]).toEqual({ date: TODAY, working: false });
    const evening = at('2026-12-01T15:10:00Z'); // 18:10 Moscow
    const p = await days(evening, patimat.id);
    expect(p[0]).toEqual({ date: TODAY, working: false });
    expect(p[1]).toEqual({ date: '2026-12-02', working: true }); // other days untouched
    expect((await days(evening, m1.id))[0]).toEqual({ date: TODAY, working: true });
  });

  it('/slots: non-empty on a working day, empty on a day off, 400 on bad params', async () => {
    const m1 = (await repo.listMasters())[0];
    const q = (date: string) => `/api/public/slots?masterId=${m1.id}&date=${date}&durationMin=60&fourHands=0`;
    const ok = await request(app).get(q(THU)).expect(200);
    expect(ok.body.slots.length).toBeGreaterThan(0);
    expect((await request(app).get(q(SAT))).body).toEqual({ slots: [] });
    await request(app).get('/api/public/slots?masterId=1&date=bad&durationMin=60').expect(400);
    await request(app).get(`/api/public/slots?masterId=${m1.id}&date=${THU}&durationMin=45`).expect(400);
  });

  it('booking: 200, repeat 409, /my finds it by 8-phone, cancel works', async () => {
    const m1 = (await repo.listMasters())[0];
    const slots = (await request(app).get(`/api/public/slots?masterId=${m1.id}&date=${THU}&durationMin=60&fourHands=0`)).body
      .slots as number[];
    const body = bookingBody({ masterId: m1.id, startMin: slots[0], force: true, secondMasterId: 3 });
    const first = await request(app).post('/api/public/bookings').send({ ...body, tgInitData: 'good' }).expect(200);
    expect(first.body.source).toBe('client');
    expect(first.body.telegramId).toBe('777');
    expect(first.body.forced).toBe(false);
    const again = await request(app).post('/api/public/bookings').send(body).expect(409);
    expect(again.body.error).toBe('slot_taken');
    expect(again.body.message).toBe('Это время только что заняли, выберите другое');

    const my = await request(app).get('/api/public/my').query({ phone: '8 900 111-22-33' }).expect(200);
    expect(my.body.bookings).toHaveLength(1);
    expect(my.body.bookings[0].masterName).toBe('Мастер 1');
    expect(my.body.notifications.length).toBeGreaterThan(0);
    await request(app).get('/api/public/my?phone=123').expect(400);

    await request(app).post(`/api/public/bookings/${first.body.id}/cancel`).send({ phone: '8 900 999-99-99' }).expect(403);
    const c = await request(app).post(`/api/public/bookings/${first.body.id}/cancel`).send({ phone: '89001112233' }).expect(200);
    expect(c.body.status).toBe('cancelled_client');
    await request(app).post('/api/public/bookings/99999/cancel').send({ phone: '89001112233' }).expect(404);
  });

  it('invalid telegram initData gives null telegramId; validation errors are 400', async () => {
    const m1 = (await repo.listMasters())[0];
    const r = await request(app)
      .post('/api/public/bookings')
      .send(bookingBody({ masterId: m1.id, startMin: 15 * 60, tgInitData: 'bad', clientName: ' ' }))
      .expect(400);
    expect(r.body.error).toBe('validation');
  });
});

describe('admin API', () => {
  it('requires the PIN', async () => {
    const r = await request(app).get('/api/admin/settings').expect(401);
    expect(r.body).toEqual({ error: 'unauthorized', message: 'Неверный PIN' });
    await request(app).get('/api/admin/settings').set('x-admin-pin', '0000').expect(401);
    await request(app).get('/api/admin/settings').set(PIN).expect(200);
    await request(app).post('/api/admin/login').send({ pin: '1234' }).expect(200, { ok: true });
    await request(app).post('/api/admin/login').send({ pin: '1' }).expect(401);
  });

  it('/day returns diary data', async () => {
    const r = await request(app).get(`/api/admin/day?date=${TODAY}`).set(PIN).expect(200);
    expect(r.body.masters).toHaveLength(6);
    expect(typeof r.body.load).toBe('number');
    expect(Array.isArray(r.body.replacementIds)).toBe(true);
    expect(typeof r.body.unread).toBe('number');
    expect(Array.isArray(r.body.warnings)).toBe(true);
    await request(app).get('/api/admin/day?date=nope').set(PIN).expect(400);
  });

  it('/day: replacements skip started bookings; replacementCount matches the Replacements screen', async () => {
    const m4 = (await repo.listMasters())[3]; // off on Tuesday; clock is 12:00 Moscow
    const started = await repo.insertBooking(raw({ masterId: m4.id, date: TODAY, startMin: 600 }));
    const later = await repo.insertBooking(raw({ masterId: m4.id, date: TODAY, startMin: 900 }));
    const future = await repo.insertBooking(raw({ masterId: m4.id, date: '2026-12-08', startMin: 900 })); // also Tuesday
    try {
      const day = await request(app).get(`/api/admin/day?date=${TODAY}`).set(PIN).expect(200);
      expect(day.body.replacementIds).toContain(later.id);
      expect(day.body.replacementIds).not.toContain(started.id);
      expect(day.body.replacementIds).not.toContain(future.id);
      const screen = (await request(app).get('/api/admin/replacements').set(PIN).expect(200)).body as unknown[];
      expect(screen.length).toBeGreaterThanOrEqual(2);
      expect(day.body.replacementCount).toBe(screen.length);
    } finally {
      for (const b of [started, later, future]) await repo.updateBooking(b.id, { status: 'cancelled_salon' });
    }
  });

  it('forced booking via API, check, reassign, cancel', async () => {
    const m1 = (await repo.listMasters())[0];
    const body = bookingBody({ masterId: m1.id, date: SAT, startMin: 600 });
    const chk = await request(app).post('/api/admin/check').set(PIN).send({ ...body }).expect(200);
    expect(chk.body.ok).toBe(false);
    await request(app).post('/api/admin/bookings').set(PIN).send(body).expect(400);
    const r = await request(app).post('/api/admin/bookings').set(PIN).send({ ...body, force: true }).expect(200);
    expect(r.body.forced).toBe(true);
    expect(r.body.source).toBe('admin');
    const day = await request(app).get(`/api/admin/day?date=${SAT}`).set(PIN).expect(200);
    expect(day.body.replacementIds).toContain(r.body.id);
    const ra = await request(app)
      .post(`/api/admin/bookings/${r.body.id}/reassign`)
      .set(PIN)
      .send({ masterId: (await repo.listMasters())[2].id, force: true })
      .expect(200);
    expect(ra.body.masterId).not.toBe(m1.id);
    const c = await request(app).post(`/api/admin/bookings/${r.body.id}/cancel`).set(PIN).expect(200);
    expect(c.body.status).toBe('cancelled_salon');
  });

  it('shifts, week, replacements, masters', async () => {
    const m1 = (await repo.listMasters())[0];
    const del = await request(app).delete(`/api/admin/shifts?masterId=${m1.id}&date=${THU}`).set(PIN).expect(200);
    expect(Array.isArray(del.body.affected)).toBe(true);
    const put = await request(app)
      .put('/api/admin/shifts')
      .set(PIN)
      .send({ masterId: m1.id, date: THU, startMin: 540, endMin: 1260 })
      .expect(200);
    expect(Array.isArray(put.body.affected)).toBe(true);
    await request(app).put('/api/admin/shifts').set(PIN).send({ masterId: m1.id, date: THU, startMin: 600, endMin: 540 }).expect(400);

    const week = await request(app).get('/api/admin/week?monday=2026-11-30').set(PIN).expect(200);
    expect(week.body.days).toHaveLength(7);
    expect(typeof week.body.replacementCount).toBe('number');
    expect(week.body.warnings['2026-12-02'].length).toBeGreaterThan(0);
    await request(app).get('/api/admin/week?monday=2026-12-01').set(PIN).expect(400);
    await request(app).post('/api/admin/week/copy').set(PIN).send({ monday: '2026-11-30' }).expect(200);

    expect(Array.isArray((await request(app).get('/api/admin/replacements').set(PIN)).body)).toBe(true);
    const bulk = await request(app).post('/api/admin/replacements/bulk').set(PIN).send({ bookingIds: [], toMasterId: m1.id }).expect(200);
    expect(bulk.body).toEqual({ moved: [], skipped: [] });

    expect((await request(app).get('/api/admin/masters').set(PIN)).body).toHaveLength(6);
    const p = await request(app).patch(`/api/admin/masters/${m1.id}`).set(PIN).send({ name: 'Мастер Один' }).expect(200);
    expect(p.body.name).toBe('Мастер Один');
    await request(app).patch(`/api/admin/masters/${m1.id}`).set(PIN).send({ name: 'Мастер 1' }).expect(200);
  });

  it('settings validation, notifications', async () => {
    await request(app).patch('/api/admin/settings').set(PIN).send({ tables: 0 }).expect(400);
    await request(app).patch('/api/admin/settings').set(PIN).send({ openMin: 700, closeMin: 600 }).expect(400);
    await request(app).patch('/api/admin/settings').set(PIN).send({ openMin: 545 }).expect(400);
    await request(app).patch('/api/admin/settings').set(PIN).send({ adminPin: '12' }).expect(400);
    const ok = await request(app).patch('/api/admin/settings').set(PIN).send({ tables: 4 }).expect(200);
    expect(ok.body.tables).toBe(4);
    expect((await request(app).get('/api/admin/notifications').set(PIN)).body.length).toBeGreaterThan(0);
    await request(app).post('/api/admin/notifications/read').set(PIN).expect(200);
    expect((await request(app).get(`/api/admin/day?date=${TODAY}`).set(PIN)).body.unread).toBe(0);
  });

  it('reset-demo restores the seed', async () => {
    await request(app).post('/api/admin/reset-demo').set(PIN).expect(200);
    expect((await repo.listMasters()).length).toBe(6);
    expect((await request(app).get('/api/public/info')).body.masters).toHaveLength(6);
  });
});

describe('input hardening', () => {
  const garbage = [
    { clientPhone: 123 },
    { clientName: 123 },
    { zones: 'face' },
    { zones: [1] },
    { masterId: 'x' },
    { startMin: '600' },
    { durationMin: null },
    { date: 5 },
  ];
  for (const over of garbage)
    it(`public and admin POST /bookings with ${JSON.stringify(over)} is 400`, async () => {
      const m1 = (await repo.listMasters())[0];
      const body = bookingBody({ masterId: m1.id, startMin: 600, ...over });
      await request(app).post('/api/public/bookings').send(body).expect(400);
      await request(app).post('/api/admin/bookings').set(PIN).send(body).expect(400);
    });

  it('bad ids and phone in cancel/reassign are not 500', async () => {
    for (const id of ['abc', '99999999999999999999', '0'])
      await request(app).post(`/api/public/bookings/${id}/cancel`).send({ phone: '89001112233' }).expect(404);
    await request(app).post('/api/public/bookings/1/cancel').send({ phone: 123 }).expect(400);
    await request(app).post('/api/admin/bookings/abc/cancel').set(PIN).expect(404);
    await request(app).post('/api/admin/bookings/abc/reassign').set(PIN).send({}).expect(404);
    await request(app).post('/api/admin/bookings/1/reassign').set(PIN).send({ masterId: 'x' }).expect(400);
  });

  it('admin /check rejects garbage', async () => {
    await request(app).post('/api/admin/check').set(PIN).send({}).expect(400);
    await request(app)
      .post('/api/admin/check')
      .set(PIN)
      .send({ date: THU, masterId: 'a', startMin: 'b', durationMin: {} })
      .expect(400);
  });
});

describe('misc', () => {
  it('unknown /api route is JSON 404, malformed JSON is 400', async () => {
    const r = await request(app).get('/api/nope').expect(404);
    expect(r.body.error).toBe('not_found');
    await request(app).post('/api/public/bookings').set('content-type', 'application/json').send('{bad').expect(400);
  });
});
