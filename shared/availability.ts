import type { Booking, Master, Settings, Shift } from './types';
import { STEP } from './zones';

export type DayContext = {
  date: string;
  masters: Master[];
  shifts: Shift[];
  /** Any status; non-active bookings are ignored. */
  bookings: Booking[];
  settings: Settings;
};

export type SlotRequest = {
  masterId: number;
  startMin: number;
  durationMin: number;
  fourHands: boolean;
  excludeBookingId?: number;
  secondMasterId?: number;
};

export type ViolationCode =
  | 'master_off_shift'
  | 'master_busy'
  | 'no_second_master'
  | 'second_off_shift'
  | 'second_busy'
  | 'no_table'
  | 'no_device'
  | 'outside_hours'
  | 'in_past';

export type Violation = { code: ViolationCode; masterId?: number; message: string };

export type Now = { date: string; minutes: number };

export type CheckResult =
  | { ok: true; secondMasterId: number | null }
  | { ok: false; violations: Violation[]; secondMasterId: number | null };

/** Active bookings of the context day, optionally without one booking (admin re-check). */
function activeBookings(ctx: DayContext, excludeId?: number): Booking[] {
  return ctx.bookings.filter((b) => b.status === 'active' && b.date === ctx.date && b.id !== excludeId);
}

/** Start minutes of every 30-min step covering [start, start+duration). */
function steps(startMin: number, durationMin: number): number[] {
  const out: number[] = [];
  for (let t = startMin; t < startMin + durationMin; t += STEP) out.push(t);
  return out;
}

/** Does the step [t, t+STEP) intersect booking b? */
function occupies(b: Booking, t: number): boolean {
  return b.startMin < t + STEP && t < b.startMin + b.durationMin;
}

function involves(b: Booking, masterId: number): boolean {
  return b.masterId === masterId || b.secondMasterId === masterId;
}

function masterName(ctx: DayContext, id: number): string {
  return ctx.masters.find((m) => m.id === id)?.name ?? `Мастер #${id}`;
}

function tablesWord(n: number): string {
  const d = n % 10;
  const h = n % 100;
  if (d === 1 && h !== 11) return 'стол';
  if (d >= 2 && d <= 4 && (h < 12 || h > 14)) return 'стола';
  return 'столов';
}

function onShift(ctx: DayContext, masterId: number, startMin: number, durationMin: number): boolean {
  const shifts = ctx.shifts.filter((s) => s.masterId === masterId && s.date === ctx.date);
  return steps(startMin, durationMin).every((t) => shifts.some((s) => s.startMin <= t && t + STEP <= s.endMin));
}

function isFree(bookings: Booking[], masterId: number, startMin: number, durationMin: number): boolean {
  return steps(startMin, durationMin).every((t) => !bookings.some((b) => involves(b, masterId) && occupies(b, t)));
}

function busyMinutes(bookings: Booking[], masterId: number): number {
  return bookings.filter((b) => involves(b, masterId)).reduce((sum, b) => sum + b.durationMin, 0);
}

function pickSecond(
  ctx: DayContext,
  bookings: Booking[],
  primaryId: number,
  startMin: number,
  durationMin: number,
): number | null {
  const candidates = ctx.masters
    .filter(
      (m) =>
        m.active &&
        m.id !== primaryId &&
        onShift(ctx, m.id, startMin, durationMin) &&
        isFree(bookings, m.id, startMin, durationMin),
    )
    .map((m) => ({ m, busy: busyMinutes(bookings, m.id) }))
    .sort((a, b) => a.busy - b.busy || a.m.sortOrder - b.m.sortOrder);
  return candidates[0]?.m.id ?? null;
}

export function masterBusyMinutes(ctx: DayContext, masterId: number): number {
  return busyMinutes(activeBookings(ctx), masterId);
}

export function pickSecondMaster(ctx: DayContext, primaryId: number, startMin: number, durationMin: number): number | null {
  return pickSecond(ctx, activeBookings(ctx), primaryId, startMin, durationMin);
}

export function checkSlot(ctx: DayContext, req: SlotRequest, now?: Now): CheckResult {
  const { masterId, startMin, durationMin, fourHands } = req;
  const { settings } = ctx;
  if (!Number.isInteger(durationMin) || durationMin <= 0 || durationMin % STEP !== 0)
    return {
      ok: false,
      violations: [{ code: 'outside_hours', message: 'Недопустимая длительность' }],
      secondMasterId: null,
    };
  const bookings = activeBookings(ctx, req.excludeBookingId);
  const violations: Violation[] = [];

  // 1. primary master
  if (!onShift(ctx, masterId, startMin, durationMin))
    violations.push({ code: 'master_off_shift', masterId, message: `${masterName(ctx, masterId)} не на смене` });
  if (!isFree(bookings, masterId, startMin, durationMin))
    violations.push({ code: 'master_busy', masterId, message: `У ${masterName(ctx, masterId)} уже есть запись` });

  // 2. second master (four hands)
  let secondMasterId: number | null = null;
  if (fourHands) {
    if (req.secondMasterId !== undefined && req.secondMasterId !== masterId) {
      const id = req.secondMasterId;
      secondMasterId = id;
      if (!onShift(ctx, id, startMin, durationMin))
        violations.push({ code: 'second_off_shift', masterId: id, message: `${masterName(ctx, id)} не на смене` });
      if (!isFree(bookings, id, startMin, durationMin))
        violations.push({ code: 'second_busy', masterId: id, message: `У ${masterName(ctx, id)} уже есть запись` });
    } else {
      secondMasterId = pickSecond(ctx, bookings, masterId, startMin, durationMin);
      if (secondMasterId === null)
        violations.push({ code: 'no_second_master', message: 'Нет свободного второго мастера' });
    }
  }

  // 3–4. tables and devices, per step
  const devicesNeeded = fourHands ? 2 : 1;
  let noTable = false;
  let noDevice = false;
  for (const t of steps(startMin, durationMin)) {
    const here = bookings.filter((b) => occupies(b, t));
    if (here.length >= settings.tables) noTable = true;
    const devicesUsed = here.reduce((n, b) => n + (b.secondMasterId !== null ? 2 : 1), 0);
    if (devicesUsed + devicesNeeded > settings.devices) noDevice = true;
  }
  if (noTable)
    violations.push({
      code: 'no_table',
      message: settings.tables === 1 ? 'Стол занят' : `Все ${settings.tables} ${tablesWord(settings.tables)} заняты`,
    });
  if (noDevice) violations.push({ code: 'no_device', message: 'Не хватает аппаратов' });

  // 5. salon hours and the past
  if (startMin < settings.openMin || startMin + durationMin > settings.closeMin)
    violations.push({ code: 'outside_hours', message: 'Вне часов работы салона' });
  if (now && (now.date > ctx.date || (now.date === ctx.date && startMin < now.minutes)))
    violations.push({ code: 'in_past', message: 'Это время уже прошло' });

  return violations.length === 0 ? { ok: true, secondMasterId } : { ok: false, violations, secondMasterId };
}

export function freeSlots(ctx: DayContext, req: Omit<SlotRequest, 'startMin'>, now?: Now): number[] {
  const out: number[] = [];
  const { openMin, closeMin } = ctx.settings;
  for (let start = openMin; start + req.durationMin <= closeMin; start += STEP)
    if (checkSlot(ctx, { ...req, startMin: start }, now).ok) out.push(start);
  return out;
}

/** Integer percent of table-minutes used by active bookings; may exceed 100. */
export function tableLoad(ctx: DayContext): number {
  const { tables, openMin, closeMin } = ctx.settings;
  const capacity = tables * (closeMin - openMin);
  if (capacity <= 0) return 0;
  const used = activeBookings(ctx).reduce((sum, b) => sum + b.durationMin, 0);
  return Math.round((used / capacity) * 100);
}
