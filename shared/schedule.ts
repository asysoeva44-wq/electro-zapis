import { STEP } from './zones';
import { addDays, formatTime } from './time';
import type { Booking, Settings, Shift } from './types';

export interface OverstaffWarning {
  startMin: number;
  endMin: number;
  count: number;
  limit: number;
}

export function weekDates(monday: string): string[] {
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}

/** Shifts of the week starting at `fromMonday`, moved forward by 7 days. */
export function copyWeekShifts(shifts: Shift[], fromMonday: string): Shift[] {
  const dates = new Set(weekDates(fromMonday));
  return shifts.filter((s) => dates.has(s.date)).map((s) => ({ ...s, date: addDays(s.date, 7) }));
}

export function needsReplacement(b: Booking, shifts: Shift[]): { primary: boolean; second: boolean } {
  if (b.status !== 'active') return { primary: false, second: false };
  const end = b.startMin + b.durationMin;
  const uncovered = (masterId: number) =>
    !shifts.some((s) => s.masterId === masterId && s.date === b.date && s.startMin <= b.startMin && s.endMin >= end);
  return {
    primary: uncovered(b.masterId),
    second: b.secondMasterId !== null && uncovered(b.secondMasterId),
  };
}

export function overstaffWarnings(date: string, shifts: Shift[], settings: Settings): OverstaffWarning[] {
  const limit = Math.min(settings.tables, settings.devices);
  const day = shifts.filter((s) => s.date === date);
  const result: OverstaffWarning[] = [];
  let cur: OverstaffWarning | null = null;
  for (let t = settings.openMin; t < settings.closeMin; t += STEP) {
    const count = new Set(day.filter((s) => s.startMin <= t && s.endMin >= t + STEP).map((s) => s.masterId)).size;
    if (count > limit) {
      if (cur) {
        cur.endMin = t + STEP;
        cur.count = Math.max(cur.count, count);
      } else {
        cur = { startMin: t, endMin: t + STEP, count, limit };
        result.push(cur);
      }
    } else {
      cur = null;
    }
  }
  return result;
}

function plural(n: number, one: string, few: string, many: string): string {
  const m100 = n % 100;
  const m10 = n % 10;
  if (m100 >= 11 && m100 <= 14) return many;
  if (m10 === 1) return one;
  if (m10 >= 2 && m10 <= 4) return few;
  return many;
}

export function overstaffText(w: OverstaffWarning): string {
  const masters = plural(w.count, 'мастер', 'мастера', 'мастеров');
  const tables = plural(w.limit, 'стол', 'стола', 'столов');
  return `Столов не хватит: ${w.count} ${masters} на ${w.limit} ${tables}, ${formatTime(w.startMin)}–${formatTime(w.endMin)}`;
}
