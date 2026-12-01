import { Router } from 'express';
import { freeSlots, type DayContext } from '../../../shared/availability';
import { addDays, normalizePhone } from '../../../shared/time';
import { DURATIONS, ZONES } from '../../../shared/zones';
import { BookingError, HORIZON_DAYS, type CreateBookingInput } from '../services/bookings';
import type { AppDeps } from './app';

export const bad = (message: string) => new BookingError('validation', message);

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function queryDate(v: unknown, name = 'date'): string {
  if (typeof v !== 'string' || !DATE_RE.test(v)) throw bad(`Недопустимая дата: ${name}`);
  const d = new Date(`${v}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) throw bad(`Недопустимая дата: ${name}`);
  return v;
}

export function queryInt(v: unknown, name: string): number {
  if (typeof v !== 'string' || !/^-?\d+$/.test(v)) throw bad(`Недопустимое значение: ${name}`);
  return Number(v);
}

/** Query of /slots: masterId, date, durationMin, fourHands -> free start minutes (Moscow "now" applied). */
export async function loadSlots(deps: AppDeps, query: Record<string, unknown>): Promise<number[]> {
  const masterId = queryInt(query.masterId, 'masterId');
  const date = queryDate(query.date);
  const durationMin = queryInt(query.durationMin, 'durationMin');
  if (!DURATIONS.includes(durationMin)) throw bad('Недопустимая длительность');
  const fourHands = query.fourHands === '1';
  const ctx: DayContext = await deps.bookings.dayContext(date);
  if (!ctx.masters.some((m) => m.id === masterId)) throw bad('Мастер не найден');
  return freeSlots(ctx, { masterId, durationMin, fourHands }, deps.bookings.now());
}

export function publicRouter(deps: AppDeps): Router {
  const r = Router();
  const { repo, bookings } = deps;

  r.get('/info', async (_req, res) => {
    const masters = (await repo.listMasters()).filter((m) => m.active);
    res.json({
      salon: { name: 'Электроэпиляция Москва Апилус', address: 'Земляной вал, 36с2, Москва' },
      masters,
      zones: ZONES,
      durations: DURATIONS,
      horizonDays: HORIZON_DAYS,
    });
  });

  r.get('/days', async (req, res) => {
    const masterId = queryInt(req.query.masterId, 'masterId');
    const today = bookings.now().date;
    const last = addDays(today, HORIZON_DAYS - 1);
    const shifts = await repo.shiftsBetween(today, last);
    res.json(
      Array.from({ length: HORIZON_DAYS }, (_, i) => {
        const date = addDays(today, i);
        return { date, working: shifts.some((s) => s.masterId === masterId && s.date === date) };
      }),
    );
  });

  r.get('/slots', async (req, res) => {
    res.json({ slots: await loadSlots(deps, req.query) });
  });

  r.post('/bookings', async (req, res) => {
    const b = req.body ?? {};
    const tg =
      typeof b.tgInitData === 'string' && b.tgInitData && deps.verifyTelegram ? deps.verifyTelegram(b.tgInitData) : null;
    // clients never get to force or pick a second master
    const input: CreateBookingInput = {
      masterId: b.masterId,
      date: b.date,
      startMin: b.startMin,
      durationMin: b.durationMin,
      zones: b.zones,
      fourHands: b.fourHands === true,
      clientName: b.clientName,
      clientPhone: b.clientPhone,
      telegramId: tg ? tg.userId : null,
      source: 'client',
    };
    res.json(await bookings.create(input));
  });

  r.get('/my', async (req, res) => {
    const phone = normalizePhone(typeof req.query.phone === 'string' ? req.query.phone : '');
    if (!phone) throw bad('Укажите корректный номер телефона');
    const [list, masters, notifications] = await Promise.all([
      repo.bookingsByPhone(phone),
      repo.listMasters(),
      repo.notificationsForPhone(phone),
    ]);
    const name = (id: number | null) => masters.find((m) => m.id === id)?.name;
    const newestFirst = [...list].sort((a, b) => b.date.localeCompare(a.date) || b.startMin - a.startMin || b.id - a.id);
    res.json({
      bookings: newestFirst.map((b) => ({
        ...b,
        masterName: name(b.masterId),
        ...(b.secondMasterId !== null ? { secondMasterName: name(b.secondMasterId) } : {}),
      })),
      notifications,
    });
  });

  r.post('/bookings/:id/cancel', async (req, res) => {
    res.json(await bookings.cancelByClient(Number(req.params.id), req.body?.phone));
  });

  return r;
}
