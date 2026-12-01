import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { validateInitData } from '../src/telegram/initData';

const TOKEN = '123456:TEST-token';
const NOW = Date.UTC(2026, 11, 1, 12, 0, 0);
const nowSec = Math.floor(NOW / 1000);

function sign(fields: Record<string, string>, token = TOKEN): string {
  const check = Object.entries(fields)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([k, v]) => `${k}=${v}`)
    .join('\n');
  const secret = createHmac('sha256', 'WebAppData').update(token).digest();
  const hash = createHmac('sha256', secret).update(check).digest('hex');
  return new URLSearchParams({ ...fields, hash }).toString();
}

const user = JSON.stringify({ id: 4242, first_name: 'Анна', username: 'anna' });

describe('validateInitData', () => {
  it('accepts a correctly signed string', () => {
    const s = sign({ auth_date: String(nowSec - 60), query_id: 'AAH', user });
    expect(validateInitData(s, TOKEN, 86400, NOW)).toEqual({ userId: '4242', firstName: 'Анна' });
  });

  it('rejects a tampered user', () => {
    const p = new URLSearchParams(sign({ auth_date: String(nowSec), user }));
    p.set('user', JSON.stringify({ id: 1, first_name: 'Evil' }));
    expect(validateInitData(p.toString(), TOKEN, 86400, NOW)).toBeNull();
  });

  it('rejects a wrong bot token', () => {
    const s = sign({ auth_date: String(nowSec), user });
    expect(validateInitData(s, 'other:token', 86400, NOW)).toBeNull();
  });

  it('rejects an expired auth_date', () => {
    const s = sign({ auth_date: String(nowSec - 86401), user });
    expect(validateInitData(s, TOKEN, 86400, NOW)).toBeNull();
  });

  it('never throws on garbage', () => {
    for (const s of ['', 'abc', 'hash=', 'hash=zz&user=%7B', '%%%']) {
      expect(validateInitData(s, TOKEN, 86400, NOW)).toBeNull();
    }
  });

  it('rejects missing hash, auth_date or user (even when signed)', () => {
    const noHash = new URLSearchParams(sign({ auth_date: String(nowSec), user }));
    noHash.delete('hash');
    expect(validateInitData(noHash.toString(), TOKEN, 86400, NOW)).toBeNull();
    expect(validateInitData(sign({ user }), TOKEN, 86400, NOW)).toBeNull();
    expect(validateInitData(sign({ auth_date: String(nowSec) }), TOKEN, 86400, NOW)).toBeNull();
  });

  it('returns null when the signed user is not valid JSON', () => {
    const s = sign({ auth_date: String(nowSec), user: '{oops' });
    expect(validateInitData(s, TOKEN, 86400, NOW)).toBeNull();
  });
});
