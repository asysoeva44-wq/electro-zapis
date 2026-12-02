import { needsReplacement } from '../../../shared/schedule';
import type { Booking, Shift } from '../../../shared/types';

export interface OffShift {
  /**
   * 'primary': the main master is off shift; the booking moves to another master (a lost second
   * master is re-picked with it). 'second': only the second master is off shift and no free one
   * was found; the main master stays and only the second is changed (spec 5.8).
   */
  kind: 'primary' | 'second';
  /** «Не на смене: Мастер 1», «Не на смене: Мастер 2 (второй мастер)». */
  label: string;
}

/** Who of a replacement booking's masters is off shift, given that day's shifts. */
export function offShift(b: Booking, shifts: Shift[], nameOf: (id: number) => string): OffShift {
  const nr = needsReplacement(b, shifts);
  const names: string[] = [];
  if (nr.primary) names.push(nameOf(b.masterId));
  if (nr.second && b.secondMasterId !== null) names.push(`${nameOf(b.secondMasterId)} (второй мастер)`);
  return {
    kind: nr.second && !nr.primary ? 'second' : 'primary',
    // empty when the shift came back between the two fetches
    label: names.length ? `Не на смене: ${names.join(' и ')}` : '',
  };
}
