import { addDays, formatDate, formatTime } from '../../../shared/time';
import type { Shift } from '../../../shared/types';
import { STEP } from '../../../shared/zones';

export interface ShiftPreset {
  label: string;
  startMin: number;
  endMin: number;
}

/** Quick shift choices in the shift sheet (spec 5.7). */
export const SHIFT_PRESETS: ShiftPreset[] = [
  { label: '9–21', startMin: 540, endMin: 1260 },
  { label: '9–15', startMin: 540, endMin: 900 },
  { label: '15–21', startMin: 900, endMin: 1260 },
];

/** «9–21» for a preset, «10:30–19:00» for any other shift, «Выходной» for none. */
export function presetLabel(shift: Shift | null): string {
  if (!shift) return 'Выходной';
  const preset = SHIFT_PRESETS.find((p) => p.startMin === shift.startMin && p.endMin === shift.endMin);
  return preset ? preset.label : `${formatTime(shift.startMin)}–${formatTime(shift.endMin)}`;
}

/** Every 30-minute mark from `fromMin` to `toMin`, both included. */
export function halfHourOptions(fromMin: number, toMin: number): number[] {
  const out: number[] = [];
  for (let m = fromMin; m <= toMin; m += STEP) out.push(m);
  return out;
}

/** «7–13 дек», or «28 дек – 3 янв» when the week crosses a month. */
export function weekLabel(monday: string): string {
  const dayMonth = (d: string) => formatDate(d).split(', ')[1];
  const [d1, m1] = dayMonth(monday).split(' ');
  const [d2, m2] = dayMonth(addDays(monday, 6)).split(' ');
  return m1 === m2 ? `${d1}–${d2} ${m1}` : `${d1} ${m1} – ${d2} ${m2}`;
}
