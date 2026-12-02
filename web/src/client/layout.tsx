import type { ReactNode } from 'react';
import { tgInitData } from '../telegram';

export const inTelegram = (): boolean => tgInitData() !== null;

/** Centered client column: ~480px wide, 16px side padding, clears the notch. */
export function Page({ children, bottomBar = false }: { children: ReactNode; bottomBar?: boolean }) {
  return (
    <div
      className={`mx-auto flex min-h-[100dvh] w-full max-w-[480px] flex-col px-4 ${bottomBar ? 'pb-32' : 'pb-8'}`}
      style={{ paddingTop: 'env(safe-area-inset-top)' }}
    >
      {children}
    </div>
  );
}

/** In-page back arrow; hidden inside Telegram, where the native BackButton is used instead. */
export function BackArrow({ onClick }: { onClick: () => void }) {
  if (inTelegram()) return null;
  return (
    <button
      type="button"
      aria-label="Назад"
      onClick={onClick}
      className="-ml-3 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-pink-700 active:bg-pink-100"
    >
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden>
        <path d="M15 5l-7 7 7 7" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  );
}

/** Primary action pinned to the bottom of the screen, above the iOS home indicator. */
export function BottomBar({ children }: { children: ReactNode }) {
  return (
    <div
      className="fixed inset-x-0 bottom-0 z-20 border-t border-pink-100 bg-bg/95 backdrop-blur"
      style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 12px)' }}
    >
      <div className="mx-auto w-full max-w-[480px] px-4 pt-3">{children}</div>
    </div>
  );
}
