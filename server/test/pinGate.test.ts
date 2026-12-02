import { describe, expect, it } from 'vitest';
import { PIN_LOCK_MS, PIN_PENDING_TTL_MS, PinGate } from '../src/telegram/pinGate';

describe('PinGate', () => {
  it('ignores text when nothing is pending', () => {
    expect(new PinGate().attempt('1', '1234', '1234')).toBe('none');
  });

  it('accepts the right PIN once', () => {
    const g = new PinGate();
    g.begin('1');
    expect(g.attempt('1', ' 1234 ', '1234')).toBe('ok');
    expect(g.attempt('1', '1234', '1234')).toBe('none');
  });

  it('expires a pending prompt after the TTL', () => {
    let t = 0;
    const g = new PinGate(() => t);
    g.begin('1');
    t = PIN_PENDING_TTL_MS;
    expect(g.attempt('1', '1234', '1234')).toBe('none');
  });

  it('locks after 5 wrong attempts and unlocks after 15 minutes', () => {
    let t = 0;
    const g = new PinGate(() => t);
    g.begin('1');
    for (let i = 0; i < 4; i++) expect(g.attempt('1', 'x', '1234')).toBe('wrong');
    expect(g.attempt('1', 'x', '1234')).toBe('locked');
    expect(g.begin('1')).toBe(false);
    expect(g.attempt('1', '1234', '1234')).toBe('locked');
    t = PIN_LOCK_MS;
    expect(g.begin('1')).toBe(true);
  });

  it('keeps chats independent', () => {
    const g = new PinGate();
    g.begin('1');
    expect(g.attempt('2', '1234', '1234')).toBe('none');
  });
});
