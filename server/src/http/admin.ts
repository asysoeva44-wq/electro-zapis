import { Router, type NextFunction, type Request, type Response } from 'express';
import { checkSlot, tableLoad } from '../../../shared/availability';
import { needsReplacement, overstaffText, overstaffWarnings, weekDates } from '../../../shared/schedule';
import { mondayOf } from '../../../shared/time';
import type { Master, Settings } from '../../../shared/types';
import { STEP } from '../../../shared/zones';
import { seedDemo } from '../db/seed';
import { hasStarted, type CreateBookingInput, type ReassignPatch } from '../services/bookings';
import type { AppDeps } from './app';
import { loadSlots } from './public';
import { bad, idField, isInt, paramId, parseBookingBody, queryDate, queryInt } from './validate';

function bodyDate(v: unknown): string {
  return queryDate(v);
}

function bodyMonday(v: unknown): string {
  const monday = queryDate(v, 'monday');
  if (mondayOf(monday) !== monday) throw bad('Дата должна быть понедельником');
  return monday;
}

function parseSettingsPatch(b: Record<string, unknown>, current: Settings): Partial<Settings> {
  const patch: Partial<Settings> = {};
  for (const key of ['tables', 'devices'] as const)
    if (b[key] !== undefined) {
      if (!isInt(b[key], 1, 20)) throw bad(`Недопустимое значение: ${key === 'tables' ? 'столы' : 'аппараты'}`);
      patch[key] = b[key] as number;
    }
  for (const key of ['openMin', 'closeMin'] as const)
    if (b[key] !== undefined) {
      if (!isInt(b[key], 0, 24 * 60) || (b[key] as number) % STEP !== 0) throw bad('Время должно быть кратно 30 минутам');
      patch[key] = b[key] as number;
    }
  if ((patch.openMin ?? current.openMin) >= (patch.closeMin ?? current.closeMin))
    throw bad('Открытие должно быть раньше закрытия');
  if (b.adminPin !== undefined) {
    if (typeof b.adminPin !== 'string' || !/^\d{4}$/.test(b.adminPin)) throw bad('PIN — это 4 цифры');
    patch.adminPin = b.adminPin;
  }
  return patch;
}

export function adminRouter(deps: AppDeps): Router {
  const r = Router();
  const { repo, bookings, schedule } = deps;

  r.post('/login', async (req, res) => {
    const pin = (await repo.getSettings()).adminPin;
    if (typeof req.body?.pin !== 'string' || req.body.pin !== pin) return unauthorized(res);
    res.json({ ok: true });
  });

  r.use(async (req: Request, res: Response, next: NextFunction) => {
    const pin = (await repo.getSettings()).adminPin;
    if (req.header('x-admin-pin') !== pin) return unauthorized(res);
    next();
  });

  r.get('/day', async (req, res) => {
    const date = queryDate(req.query.date);
    const now = bookings.now();
    const [ctx, replacements] = await Promise.all([bookings.dayContext(date), schedule.replacements(now.date)]);
    const replacementIds = ctx.bookings
      .filter((b) => b.status === 'active' && !hasStarted(b, now))
      .filter((b) => {
        const nr = needsReplacement(b, ctx.shifts);
        return nr.primary || nr.second;
      })
      .map((b) => b.id);
    res.json({
      date,
      masters: ctx.masters,
      shifts: ctx.shifts,
      bookings: ctx.bookings,
      load: tableLoad(ctx),
      replacementIds,
      replacementCount: replacements.length,
      warnings: overstaffWarnings(date, ctx.shifts, ctx.settings).map((w) => ({ ...w, text: overstaffText(w) })),
      unread: await repo.unreadSalonCount(),
    });
  });

  r.post('/check', async (req, res) => {
    const b = req.body ?? {};
    const date = bodyDate(b.date);
    if (!isInt(b.startMin, 0, 24 * 60) || !isInt(b.durationMin, 1, 24 * 60)) throw bad('Недопустимое время начала');
    const masterId = idField(b.masterId);
    for (const k of ['secondMasterId', 'excludeBookingId'])
      if (b[k] !== undefined && b[k] !== null) idField(b[k], 'Некорректный запрос');
    const ctx = await bookings.dayContext(date);
    res.json(
      checkSlot(
        ctx,
        {
          masterId,
          startMin: b.startMin,
          durationMin: b.durationMin,
          fourHands: b.fourHands === true,
          secondMasterId: b.secondMasterId ?? undefined,
          excludeBookingId: b.excludeBookingId ?? undefined,
        },
        bookings.now(),
      ),
    );
  });

  r.get('/slots', async (req, res) => {
    res.json({ slots: await loadSlots(deps, req.query) });
  });

  r.post('/bookings', async (req, res) => {
    const b = req.body ?? {};
    if (b.secondMasterId !== undefined && b.secondMasterId !== null) idField(b.secondMasterId);
    const input: CreateBookingInput = {
      ...parseBookingBody(b),
      telegramId: null,
      source: 'admin',
      force: b.force === true,
      secondMasterId: typeof b.secondMasterId === 'number' ? b.secondMasterId : undefined,
    };
    res.json(await bookings.create(input));
  });

  r.post('/bookings/:id/cancel', async (req, res) => {
    res.json(await bookings.cancelBySalon(paramId(req.params.id)));
  });

  r.post('/bookings/:id/reassign', async (req, res) => {
    const b = req.body ?? {};
    const patch: ReassignPatch = {};
    if (b.masterId !== undefined) {
      patch.masterId = idField(b.masterId);
    }
    if (b.secondMasterId !== undefined) {
      patch.secondMasterId = b.secondMasterId === null ? null : idField(b.secondMasterId);
    }
    patch.force = b.force === true;
    res.json(await bookings.reassign(paramId(req.params.id), patch));
  });

  r.get('/week', async (req, res) => {
    const monday = bodyMonday(req.query.monday);
    const days = weekDates(monday);
    const [masters, shifts, settings, replacements] = await Promise.all([
      repo.listMasters(),
      repo.shiftsBetween(days[0], days[6]),
      repo.getSettings(),
      schedule.replacements(bookings.now().date),
    ]);
    res.json({
      days,
      masters,
      shifts,
      warnings: Object.fromEntries(
        days.map((d) => [
          d,
          overstaffWarnings(d, shifts.filter((s) => s.date === d), settings).map((w) => ({ ...w, text: overstaffText(w) })),
        ]),
      ),
      replacementCount: replacements.length,
    });
  });

  r.put('/shifts', async (req, res) => {
    const b = req.body ?? {};
    const date = bodyDate(b.date);
    if (!isInt(b.masterId, 1, 2147483647)) throw bad('Мастер не найден');
    if (!isInt(b.startMin, 0, 24 * 60) || !isInt(b.endMin, 0, 24 * 60) || b.startMin % STEP || b.endMin % STEP)
      throw bad('Неверный интервал смены');
    res.json(await schedule.setShift(b.masterId, date, { startMin: b.startMin, endMin: b.endMin }));
  });

  r.delete('/shifts', async (req, res) => {
    const masterId = queryInt(req.query.masterId, 'masterId');
    res.json(await schedule.setShift(masterId, queryDate(req.query.date), null));
  });

  r.post('/week/copy', async (req, res) => {
    res.json(await schedule.copyWeek(bodyMonday(req.body?.monday)));
  });

  r.get('/replacements', async (_req, res) => {
    res.json(await schedule.replacements(bookings.now().date));
  });

  r.post('/replacements/bulk', async (req, res) => {
    const { bookingIds, toMasterId } = req.body ?? {};
    if (!Array.isArray(bookingIds) || !bookingIds.every((i) => isInt(i, 1, 2147483647)) || !isInt(toMasterId, 1, 2147483647))
      throw bad('Некорректный запрос');
    res.json(await schedule.bulkReassign(bookingIds, toMasterId));
  });

  r.get('/masters', async (_req, res) => {
    res.json(await repo.listMasters());
  });

  r.patch('/masters/:id', async (req, res) => {
    const id = paramId(req.params.id);
    if (!(await repo.listMasters()).some((m) => m.id === id)) return void res.status(404).json({ error: 'not_found', message: 'Мастер не найден' });
    const b = req.body ?? {};
    const patch: Partial<Omit<Master, 'id'>> = {};
    if (b.name !== undefined) {
      if (typeof b.name !== 'string' || !b.name.trim()) throw bad('Укажите имя мастера');
      patch.name = b.name.trim();
    }
    for (const key of ['doesMale', 'active'] as const)
      if (b[key] !== undefined) {
        if (typeof b[key] !== 'boolean') throw bad('Некорректный запрос');
        patch[key] = b[key];
      }
    if (b.sortOrder !== undefined) {
      if (!isInt(b.sortOrder, 0, 1000)) throw bad('Некорректный запрос');
      patch.sortOrder = b.sortOrder;
    }
    res.json(await repo.updateMaster(id, patch));
  });

  r.get('/settings', async (_req, res) => {
    res.json(await repo.getSettings());
  });

  r.patch('/settings', async (req, res) => {
    res.json(await repo.updateSettings(parseSettingsPatch(req.body ?? {}, await repo.getSettings())));
  });

  r.get('/notifications', async (_req, res) => {
    res.json(await repo.salonNotifications());
  });

  r.post('/notifications/read', async (_req, res) => {
    await repo.markSalonRead();
    res.json({ ok: true });
  });

  r.post('/reset-demo', async (_req, res) => {
    await repo.resetAll();
    await seedDemo(repo, bookings.now().date);
    res.json({ ok: true });
  });

  return r;
}

function unauthorized(res: Response): void {
  res.status(401).json({ error: 'unauthorized', message: 'Неверный PIN' });
}
