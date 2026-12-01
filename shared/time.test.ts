import { describe, expect, test } from 'vitest';
import { addDays, formatDate, formatDuration, formatTime, mondayOf, normalizePhone, nowMoscow, weekday } from './time';

describe('time', () => {
  test('nowMoscow is UTC+3 regardless of host TZ', () => {
    expect(nowMoscow(new Date('2026-12-01T22:10:00Z'))).toEqual({ date: '2026-12-02', minutes: 70 });
  });
  test('calendar helpers', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(weekday('2026-12-07')).toBe(0);
    expect(mondayOf('2026-12-06')).toBe('2026-11-30');
    expect(formatDate('2026-12-12')).toBe('сб, 12 дек');
    expect(formatTime(570)).toBe('09:30');
  });
  test('normalizePhone', () => {
    for (const p of ['8 964 011-91-19', '+7 (964) 011-91-19', '9640119119', '79640119119'])
      expect(normalizePhone(p)).toBe('+79640119119');
    expect(normalizePhone('12345')).toBeNull();
  });
  test('formatDuration', () => {
    expect(formatDuration(30)).toBe('30 мин');
    expect(formatDuration(60)).toBe('1 ч');
    expect(formatDuration(90)).toBe('1 ч 30 мин');
    expect(formatDuration(120)).toBe('2 ч');
    expect(formatDuration(150)).toBe('2 ч 30 мин');
    expect(formatDuration(240)).toBe('4 ч');
  });
});
