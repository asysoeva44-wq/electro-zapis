import { describe, expect, it } from 'vitest';
import type { Shift } from '../../../shared/types';
import { halfHourOptions, presetLabel, SHIFT_PRESETS, weekLabel } from './shiftPresets';

const shift = (startMin: number, endMin: number): Shift => ({ masterId: 1, date: '2026-12-07', startMin, endMin });

describe('SHIFT_PRESETS', () => {
  it('has the three quick shifts', () => {
    expect(SHIFT_PRESETS).toEqual([
      { label: '9–21', startMin: 540, endMin: 1260 },
      { label: '9–15', startMin: 540, endMin: 900 },
      { label: '15–21', startMin: 900, endMin: 1260 },
    ]);
  });
});

describe('presetLabel', () => {
  it('names a preset shift by its short label', () => {
    expect(presetLabel(shift(540, 1260))).toBe('9–21');
    expect(presetLabel(shift(900, 1260))).toBe('15–21');
  });
  it('shows a custom shift as start–end times', () => {
    expect(presetLabel(shift(630, 1140))).toBe('10:30–19:00');
  });
  it('calls no shift a day off', () => {
    expect(presetLabel(null)).toBe('Выходной');
  });
});

describe('halfHourOptions', () => {
  it('lists every 30 minutes from open to close inclusive', () => {
    expect(halfHourOptions(540, 660)).toEqual([540, 570, 600, 630, 660]);
  });
});

describe('weekLabel', () => {
  it('shares the month when the week is inside one', () => {
    expect(weekLabel('2026-12-07')).toBe('7–13 дек');
  });
  it('names both months when the week crosses one', () => {
    expect(weekLabel('2026-12-28')).toBe('28 дек – 3 янв');
  });
});
