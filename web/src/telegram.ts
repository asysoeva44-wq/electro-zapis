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

export const tg: TgWebApp | undefined = typeof window === 'undefined' ? undefined : window.Telegram?.WebApp;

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
  return tg?.initData ? tg.initData : null;
}

export function tgUserName(): string | null {
  const u = tg?.initDataUnsafe?.user;
  if (!u?.first_name) return null;
  return [u.first_name, u.last_name].filter(Boolean).join(' ');
}

/** Show Telegram's native back button while `onBack` is set. */
export function useTelegramBack(onBack: (() => void) | null): void {
  useEffect(() => {
    const back = tg?.BackButton;
    if (!back || !onBack) return;
    back.onClick(onBack);
    back.show();
    return () => {
      back.offClick(onBack);
      back.hide();
    };
  }, [onBack]);
}
