/** Formats whatever is in the phone field as `+7 (___) ___-__-__`, filled as far as digits go. */
export function formatPhoneInput(value: string): string {
  let digits = value.replace(/\D/g, '');
  if (digits[0] === '7' || digits[0] === '8') digits = digits.slice(1);
  const n = digits.slice(0, 10);
  if (!n) return '';
  let out = `+7 (${n.slice(0, 3)}`;
  if (n.length > 3) out += `) ${n.slice(3, 6)}`;
  if (n.length > 6) out += `-${n.slice(6, 8)}`;
  if (n.length > 8) out += `-${n.slice(8, 10)}`;
  return out;
}

const LAST_PHONE_KEY = 'lastPhone';

export function loadLastPhone(): string {
  try {
    return localStorage.getItem(LAST_PHONE_KEY) ?? '';
  } catch {
    return '';
  }
}

export function saveLastPhone(phone: string): void {
  try {
    localStorage.setItem(LAST_PHONE_KEY, phone);
  } catch {
    /* storage unavailable */
  }
}
