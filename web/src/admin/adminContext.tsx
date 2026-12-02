import { createContext, useContext } from 'react';
import type { Settings } from '../../../shared/types';

export interface AdminContextValue {
  settings: Settings;
  /** Replaces the loaded settings after the Settings screen saves or the demo is reset. */
  setSettings: (s: Settings) => void;
  /** Unread salon notifications (bell badge). */
  unread: number;
  setUnread: (n: number) => void;
  /** Day shown in the diary; kept here so it survives a trip to «+» and back. */
  diaryDate: string;
  setDiaryDate: (date: string) => void;
  /** Reports an API failure: 401 logs out back to the PIN screen, anything else is toasted. */
  onError: (e: unknown) => void;
}

export const AdminContext = createContext<AdminContextValue | null>(null);

export function useAdmin(): AdminContextValue {
  const ctx = useContext(AdminContext);
  if (!ctx) throw new Error('useAdmin outside AdminApp');
  return ctx;
}

/** «1 запись», «3 записи», «5 записей». */
export function pluralRu(n: number, one: string, few: string, many: string): string {
  const d = n % 10;
  const h = n % 100;
  if (d === 1 && h !== 11) return one;
  if (d >= 2 && d <= 4 && (h < 12 || h > 14)) return few;
  return many;
}

export const NOTIFIED = 'Клиентке отправлено уведомление';
