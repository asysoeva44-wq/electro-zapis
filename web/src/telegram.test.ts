import { afterEach, describe, expect, it, vi } from 'vitest';
import { TELEGRAM_SCRIPT_URL, getTg, loadTelegramScript, shouldLoadTelegram, tgInitData } from './telegram';

afterEach(() => {
  vi.useRealTimers();
  document.head.querySelectorAll('script').forEach((s) => s.remove());
  delete window.Telegram;
});

describe('shouldLoadTelegram', () => {
  it('loads only when Telegram launch params are present', () => {
    expect(shouldLoadTelegram({ hash: '#tgWebAppData=query_id%3D1&tgWebAppVersion=7.0', search: '' })).toBe(true);
    expect(shouldLoadTelegram({ hash: '', search: '?tgWebAppStartParam=x' })).toBe(true);
    expect(shouldLoadTelegram({ hash: '#x=1&tgWebAppPlatform=ios', search: '' })).toBe(true);
    expect(shouldLoadTelegram({ hash: '', search: '' })).toBe(false);
    expect(shouldLoadTelegram({ hash: '#top', search: '?phone=1' })).toBe(false);
  });

  it('a reload inside Telegram (params kept in sessionStorage) still loads', () => {
    expect(shouldLoadTelegram({ hash: '', search: '' }, '{"tgWebAppData":"a","tgWebAppVersion":"7.0"}')).toBe(true);
    expect(shouldLoadTelegram({ hash: '', search: '' }, '{}')).toBe(false);
  });
});

describe('loadTelegramScript', () => {
  it('adds an async script and resolves true on load', async () => {
    const p = loadTelegramScript(3000);
    const s = document.head.querySelector('script')!;
    expect(s.src).toBe(TELEGRAM_SCRIPT_URL);
    expect(s.async).toBe(true);
    s.onload!(new Event('load'));
    await expect(p).resolves.toBe(true);
  });

  it('gives up after the timeout; a late load still initialises', async () => {
    vi.useFakeTimers();
    const late = vi.fn();
    const p = loadTelegramScript(3000, late);
    vi.advanceTimersByTime(3000);
    await expect(p).resolves.toBe(false);
    document.head.querySelector('script')!.onload!(new Event('load'));
    expect(late).toHaveBeenCalledOnce();
  });

  it('resolves false on a network error', async () => {
    const p = loadTelegramScript(3000);
    document.head.querySelector('script')!.onerror!(new Event('error'));
    await expect(p).resolves.toBe(false);
  });
});

it('getTg reads window.Telegram at call time, after the script arrived', () => {
  expect(getTg()).toBeUndefined();
  expect(tgInitData()).toBeNull();
  window.Telegram = { WebApp: { initData: 'abc' } as never };
  expect(getTg()?.initData).toBe('abc');
  expect(tgInitData()).toBe('abc');
});
