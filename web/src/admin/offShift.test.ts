import { describe, expect, it } from 'vitest';
import type { Booking, Shift } from '../../../shared/types';
import { offShift } from './offShift';

const DATE = '2026-12-07';
const booking = (secondMasterId: number | null = 2): Booking => ({
  id: 1,
  masterId: 1,
  secondMasterId,
  date: DATE,
  startMin: 600,
  durationMin: 60,
  zones: ['legs_lower'],
  clientName: 'Анна',
  clientPhone: '+79640119119',
  telegramId: null,
  source: 'client',
  status: 'active',
  forced: false,
  adminComment: null,
  createdAt: '2026-12-01T10:00:00Z',
});
const shift = (masterId: number): Shift => ({ masterId, date: DATE, startMin: 540, endMin: 1260 });
const nameOf = (id: number) => `Мастер ${id}`;

describe('offShift', () => {
  it('main master off shift: move the booking to another master', () => {
    expect(offShift(booking(null), [], nameOf)).toEqual({ kind: 'primary', label: 'Не на смене: Мастер 1' });
    expect(offShift(booking(2), [shift(2)], nameOf)).toEqual({ kind: 'primary', label: 'Не на смене: Мастер 1' });
  });
  it('only the second master off shift: keep the main master, pick a new second', () => {
    expect(offShift(booking(2), [shift(1)], nameOf)).toEqual({
      kind: 'second',
      label: 'Не на смене: Мастер 2 (второй мастер)',
    });
  });
  it('both off shift: treated as the main master case, both named', () => {
    expect(offShift(booking(2), [], nameOf)).toEqual({
      kind: 'primary',
      label: 'Не на смене: Мастер 1 и Мастер 2 (второй мастер)',
    });
  });
});
