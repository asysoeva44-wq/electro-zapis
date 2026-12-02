import { describe, expect, test } from 'vitest';
import { durationOptions, validateZones } from './zones';

describe('zones', () => {
  test('durationOptions', () => {
    expect(durationOptions(['armpits'])).toEqual([30, 60, 90, 120, 150, 180, 210, 240]);
    expect(durationOptions(['armpits', 'full_body'])).toEqual([180, 210, 240]);
  });
  test('validateZones', () => {
    expect(validateZones([], true)).toBe('Выберите хотя бы одну зону');
    expect(validateZones(['male'], false)).toBe('Этот мастер не делает мужскую эпиляцию');
    expect(validateZones(['male', 'face'], true)).toBeNull();
  });
});
