import { createHmac, timingSafeEqual } from 'node:crypto';

export interface TelegramUser {
  userId: string;
  firstName: string;
}

/** Validates Telegram WebApp initData. Returns the user, or null for anything invalid. Never throws. */
export function validateInitData(
  initData: string,
  botToken: string,
  maxAgeSec = 86400,
  now = Date.now(),
): TelegramUser | null {
  try {
    const params = new URLSearchParams(initData);
    const hash = params.get('hash');
    if (!hash || !/^[0-9a-f]{64}$/i.test(hash)) return null;
    params.delete('hash');

    const check = [...params.entries()]
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([k, v]) => `${k}=${v}`)
      .join('\n');
    const secret = createHmac('sha256', 'WebAppData').update(botToken).digest();
    const expected = createHmac('sha256', secret).update(check).digest();
    const given = Buffer.from(hash, 'hex');
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;

    const authDate = Number(params.get('auth_date'));
    if (!Number.isFinite(authDate) || authDate <= 0) return null;
    if (now / 1000 - authDate > maxAgeSec) return null;

    const user = JSON.parse(params.get('user') ?? '') as { id?: unknown; first_name?: unknown };
    if (typeof user.id !== 'number' && typeof user.id !== 'string') return null;
    return { userId: String(user.id), firstName: typeof user.first_name === 'string' ? user.first_name : '' };
  } catch {
    return null;
  }
}
