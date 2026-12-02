import type { Booking, Master, Shift } from '../../../shared/types';
import { formatTime } from '../../../shared/time';
import type { AdminDay, WarningItem } from '../api';

/** Vertical scale of the diary: 1 minute = 1.2px (1 hour = 72px). */
export const PX_PER_MIN = 1.2;

export type BlockAlert = 'forced' | 'replacement' | null;

/** Reason shown on a red-bordered block and in the booking card. */
export const ALERT_TEXT = { forced: 'Записано с нарушением правил', replacement: 'Нужна замена мастера' } as const;

export interface DiaryBlock {
  booking: Booking;
  top: number;
  height: number;
  role: 'primary' | 'second';
  alert: BlockAlert;
}

export interface DiaryColumn {
  master: Master;
  shift: Shift | null;
  blocks: DiaryBlock[];
  free: { startMin: number; endMin: number }[];
}

/**
 * Lays out one diary day: a column per master who works that day or has active bookings,
 * booking blocks positioned from `openMin`, and free gaps inside the master's shift.
 * A four-hands booking appears in both masters' columns.
 */
export function diaryLayout(day: AdminDay, openMin: number, _closeMin: number): { columns: DiaryColumn[] } {
  const active = day.bookings.filter((b) => b.status === 'active' && b.date === day.date);
  const replacement = new Set(day.replacementIds);
  const masters = [...day.masters].sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id);

  const columns: DiaryColumn[] = [];
  for (const master of masters) {
    const shift = day.shifts.find((s) => s.masterId === master.id && s.date === day.date) ?? null;
    const mine = active
      .filter((b) => b.masterId === master.id || b.secondMasterId === master.id)
      .sort((a, b) => a.startMin - b.startMin || a.id - b.id);
    if (!shift && mine.length === 0) continue;

    const blocks: DiaryBlock[] = mine.map((b) => ({
      booking: b,
      top: (b.startMin - openMin) * PX_PER_MIN,
      height: b.durationMin * PX_PER_MIN,
      role: b.masterId === master.id ? 'primary' : 'second',
      alert: replacement.has(b.id) ? 'replacement' : b.forced ? 'forced' : null,
    }));

    const free: DiaryColumn['free'] = [];
    if (shift) {
      let cursor = shift.startMin;
      for (const b of mine) {
        const end = b.startMin + b.durationMin;
        if (b.startMin > cursor) free.push({ startMin: cursor, endMin: Math.min(b.startMin, shift.endMin) });
        cursor = Math.max(cursor, end);
        if (cursor >= shift.endMin) break;
      }
      if (cursor < shift.endMin) free.push({ startMin: cursor, endMin: shift.endMin });
    }
    columns.push({ master, shift, blocks, free: free.filter((f) => f.endMin > f.startMin) });
  }
  return { columns };
}

/**
 * The day's overstaff warnings as one short line of intervals, so they do not push the grid down;
 * the full «5 мастеров на 4 стола» text stays in the timesheet.
 */
export function warningLine(warnings: WarningItem[]): string {
  const prefix = 'Столов не хватит: ';
  const spans = warnings.map((w) =>
    typeof w.startMin === 'number' && typeof w.endMin === 'number'
      ? `${formatTime(w.startMin)}–${formatTime(w.endMin)}`
      : w.text.replace(prefix, ''),
  );
  return prefix + spans.join(', ');
}
