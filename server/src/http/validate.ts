import { BookingError, type CreateBookingInput } from '../services/bookings';
import type { ZoneId } from '../../../shared/zones';

export const bad = (message: string) => new BookingError('validation', message);

export const isInt = (v: unknown, min: number, max: number): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;

const INT32 = 2147483647;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function queryDate(v: unknown, name = 'date'): string {
  if (typeof v !== 'string' || !DATE_RE.test(v)) throw bad(`Недопустимая дата: ${name}`);
  const d = new Date(`${v}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) throw bad(`Недопустимая дата: ${name}`);
  return v;
}

export function queryInt(v: unknown, name: string): number {
  if (typeof v !== 'string' || !/^\d{1,10}$/.test(v) || Number(v) > INT32) throw bad(`Недопустимое значение: ${name}`);
  return Number(v);
}

/** Route :id param; anything that is not a plausible id is simply not found. */
export function paramId(v: unknown): number {
  if (typeof v !== 'string' || !/^\d{1,10}$/.test(v) || Number(v) < 1 || Number(v) > INT32)
    throw new BookingError('not_found', 'Не найдено');
  return Number(v);
}

export const idField = (v: unknown, message = 'Мастер не найден'): number => {
  if (!isInt(v, 1, INT32)) throw bad(message);
  return v;
};

/** Typed core of a booking body shared by the public and admin routes. */
export function parseBookingBody(b: Record<string, any>): Omit<CreateBookingInput, 'source' | 'telegramId'> {
  if (typeof b.clientName !== 'string') throw bad('Укажите имя');
  if (typeof b.clientPhone !== 'string') throw bad('Укажите корректный номер телефона');
  if (!Array.isArray(b.zones) || !b.zones.every((z) => typeof z === 'string')) throw bad('Неизвестная зона');
  if (!isInt(b.startMin, 0, 24 * 60) || !isInt(b.durationMin, 1, 24 * 60)) throw bad('Недопустимое время начала');
  return {
    masterId: idField(b.masterId),
    date: queryDate(b.date),
    startMin: b.startMin,
    durationMin: b.durationMin,
    zones: b.zones as ZoneId[],
    fourHands: b.fourHands === true,
    clientName: b.clientName,
    clientPhone: b.clientPhone,
  };
}
