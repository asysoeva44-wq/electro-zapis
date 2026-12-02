import { describe, expect, it } from 'vitest';
import { formatPhoneInput } from './phone';

describe('formatPhoneInput', () => {
  it('formats as the user types', () => {
    expect(formatPhoneInput('')).toBe('');
    expect(formatPhoneInput('9')).toBe('+7 (9');
    expect(formatPhoneInput('+7 (9')).toBe('+7 (9');
    expect(formatPhoneInput('+7 (9646')).toBe('+7 (964) 6');
    expect(formatPhoneInput('9640119119')).toBe('+7 (964) 011-91-19');
  });
  it('treats a leading 8 or 7 as the country code', () => {
    expect(formatPhoneInput('8 964 011-91-19')).toBe('+7 (964) 011-91-19');
    expect(formatPhoneInput('+79640119119')).toBe('+7 (964) 011-91-19');
  });
  it('drops extra digits and lets the field be cleared', () => {
    expect(formatPhoneInput('+7 (964) 011-91-195')).toBe('+7 (964) 011-91-19');
    expect(formatPhoneInput('+7 (')).toBe('');
  });
});
