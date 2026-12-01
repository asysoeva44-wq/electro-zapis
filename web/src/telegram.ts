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

function isLight(hex: string): boolean {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return false;
  const n = parseInt(m[1], 16);
  const lum = 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255);
  return lum > 186;
}

export function initTelegram(): void {
  if (!tg) return;
  try {
    tg.ready();
    tg.expand();
    const bg = tg.themeParams?.bg_color;
    // brand is light-only: take Telegram's background only when it is light too
    if (bg && isLight(bg)) document.documentElement.style.setProperty('--bg', bg);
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
