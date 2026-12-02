import { useEffect } from 'react';

interface TgWebApp {
  initData: string;
  initDataUnsafe?: { user?: { first_name?: string; last_name?: string } };
  themeParams?: { bg_color?: string };
  ready(): void;
  expand(): void;
  BackButton: { show(): void; hide(): void; onClick(cb: () => void): void; offClick(cb: () => void): void };
}

declare global {
  interface Window {
    Telegram?: { WebApp?: TgWebApp };
  }
}

/** Telegram's script is loaded on demand (see bootTelegram), so this is read on every use, not once. */
export function getTg(): TgWebApp | undefined {
  return typeof window === 'undefined' ? undefined : window.Telegram?.WebApp;
}

export const TELEGRAM_SCRIPT_URL = 'https://telegram.org/js/telegram-web-app.js';
/** How long the page waits for telegram.org before it carries on as a plain web page. */
export const TELEGRAM_LOAD_TIMEOUT_MS = 3000;
/** Where telegram-web-app.js keeps the launch params, so a reload inside Telegram still counts. */
const TG_SESSION_KEY = '__telegram__initParams';

/**
 * Telegram opens a Mini App with `#tgWebAppData=...&tgWebAppVersion=...` (or `?tgWebApp...`).
 * Only then is telegram.org needed; a plain browser link never waits for it.
 */
export function shouldLoadTelegram(loc: { hash: string; search: string }, storedParams: string | null = null): boolean {
  if (/[#&?]tgWebApp/.test(loc.hash) || /[?&]tgWebApp/.test(loc.search)) return true;
  return storedParams !== null && /tgWebApp/.test(storedParams);
}

function storedTelegramParams(): string | null {
  try {
    return window.sessionStorage.getItem(TG_SESSION_KEY);
  } catch {
    return null;
  }
}

/**
 * Adds telegram-web-app.js and resolves once it loaded (true), failed or timed out (false).
 * A script that arrives after the timeout still initialises Telegram via `onLateLoad`.
 */
export function loadTelegramScript(timeoutMs = TELEGRAM_LOAD_TIMEOUT_MS, onLateLoad?: () => void): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(ok);
    };
    const timer = setTimeout(() => finish(false), timeoutMs);
    const script = document.createElement('script');
    script.src = TELEGRAM_SCRIPT_URL;
    script.async = true;
    script.onload = () => {
      if (settled) onLateLoad?.();
      finish(true);
    };
    script.onerror = () => finish(false);
    document.head.appendChild(script);
  });
}

/** Loads and initialises Telegram only when opened as a Mini App; never waits longer than the timeout. */
export async function bootTelegram(): Promise<void> {
  if (!shouldLoadTelegram(window.location, storedTelegramParams())) return;
  if (await loadTelegramScript(TELEGRAM_LOAD_TIMEOUT_MS, initTelegram)) initTelegram();
}

/** `#rrggbb` -> [r, g, b], or null for anything else. */
function rgbOf(hex: string): [number, number, number] | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
}

function isLight([r, g, b]: [number, number, number]): boolean {
  return 0.299 * r + 0.587 * g + 0.114 * b > 186;
}

export function initTelegram(): void {
  const tg = getTg();
  if (!tg) return;
  try {
    tg.ready();
    tg.expand();
    const bg = tg.themeParams?.bg_color;
    // brand is light-only: take Telegram's background only when it is light too
    // theme colours are `r g b` channels (see theme.css), not hex
    const rgb = bg ? rgbOf(bg) : null;
    if (rgb && isLight(rgb)) document.documentElement.style.setProperty('--bg', rgb.join(' '));
  } catch {
    /* not inside Telegram */
  }
}

export function tgInitData(): string | null {
  const tg = getTg();
  return tg?.initData ? tg.initData : null;
}

export function tgUserName(): string | null {
  const u = getTg()?.initDataUnsafe?.user;
  if (!u?.first_name) return null;
  return [u.first_name, u.last_name].filter(Boolean).join(' ');
}

/** Show Telegram's native back button while `onBack` is set. */
export function useTelegramBack(onBack: (() => void) | null): void {
  useEffect(() => {
    const back = getTg()?.BackButton;
    if (!back || !onBack) return;
    back.onClick(onBack);
    back.show();
    return () => {
      back.offClick(onBack);
      back.hide();
    };
  }, [onBack]);
}
