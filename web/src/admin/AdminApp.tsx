import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, Route, Routes, useLocation } from 'react-router-dom';
import { nowMoscow } from '../../../shared/time';
import type { Settings } from '../../../shared/types';
import { api, ApiError, getAdminPin, setAdminPin } from '../api';
import { Button } from '../ui/Button';
import { TabBar, type Tab } from '../ui/TabBar';
import { useToast } from '../ui/Toast';
import { AdminContext, type AdminContextValue } from './adminContext';
import { Diary } from './Diary';
import { Login } from './Login';
import { NewBooking } from './NewBooking';
import { Notifications } from './Notifications';

const TABS: Tab[] = [
  { to: '/admin', label: 'Ежедневник', end: true },
  { to: '/admin/timesheet', label: 'Табель' },
  { to: '/admin/masters', label: 'Мастера' },
  { to: '/admin/settings', label: 'Настройки' },
];

const TITLES: Record<string, string> = {
  '/admin': 'Ежедневник',
  '/admin/timesheet': 'Табель',
  '/admin/masters': 'Мастера',
  '/admin/settings': 'Настройки',
  '/admin/replacements': 'Замена мастера',
  '/admin/notifications': 'Уведомления',
};

export function AdminApp() {
  const toast = useToast();
  const [authed, setAuthed] = useState(() => getAdminPin() !== null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [unread, setUnread] = useState(0);
  const [diaryDate, setDiaryDate] = useState(() => nowMoscow().date);

  const logout = useCallback(() => {
    setAdminPin(null);
    setSettings(null);
    setAuthed(false);
  }, []);

  const onError = useCallback(
    (e: unknown) => {
      if (e instanceof ApiError && e.status === 401) {
        logout();
        toast('Введите PIN ещё раз');
        return;
      }
      toast(e instanceof ApiError ? e.message : 'Что-то пошло не так');
    },
    [logout, toast],
  );

  useEffect(() => {
    if (!authed) return;
    let cancelled = false;
    setLoadError(null);
    api.admin
      .settings()
      .then((s) => !cancelled && setSettings(s))
      .catch((e) => {
        if (cancelled) return;
        if (e instanceof ApiError && e.status === 401) logout();
        else setLoadError(e instanceof ApiError ? e.message : 'Что-то пошло не так');
      });
    return () => {
      cancelled = true;
    };
  }, [authed, attempt, logout]);

  const value = useMemo<AdminContextValue | null>(
    () => (settings ? { settings, unread, setUnread, diaryDate, setDiaryDate, onError } : null),
    [settings, unread, diaryDate, onError],
  );

  if (!authed)
    return (
      <Login
        onSuccess={(pin) => {
          setAdminPin(pin);
          setAuthed(true);
        }}
      />
    );

  if (!value)
    return (
      <div className="flex min-h-[100dvh] flex-col items-center justify-center gap-4 px-4 text-center">
        {loadError ? (
          <>
            <p className="text-muted">{loadError}</p>
            <Button variant="secondary" onClick={() => setAttempt((n) => n + 1)}>
              Повторить
            </Button>
          </>
        ) : (
          <p className="text-muted">Загружаем…</p>
        )}
      </div>
    );

  return (
    <AdminContext.Provider value={value}>
      <Routes>
        <Route path="new" element={<NewBooking />} />
        <Route
          path="*"
          element={
            <Shell unread={unread}>
              <Routes>
                <Route index element={<Diary />} />
                <Route path="notifications" element={<Notifications />} />
                <Route path="timesheet" element={<Placeholder />} />
                <Route path="masters" element={<Placeholder />} />
                <Route path="settings" element={<Placeholder />} />
                <Route path="replacements" element={<Placeholder />} />
                <Route path="*" element={<Diary />} />
              </Routes>
            </Shell>
          }
        />
      </Routes>
    </AdminContext.Provider>
  );
}

/** Full-height admin frame: header with the bell, scrolling content, bottom tab bar. */
function Shell({ unread, children }: { unread: number; children: ReactNode }) {
  const { pathname } = useLocation();
  const title = TITLES[pathname.replace(/\/$/, '')] ?? 'Ежедневник';
  return (
    <div className="mx-auto flex h-[100dvh] w-full max-w-lg flex-col" style={{ paddingTop: 'env(safe-area-inset-top)' }}>
      <header className="flex min-h-[56px] shrink-0 items-center justify-between gap-2 px-4">
        <h1 className="truncate text-xl font-semibold">{title}</h1>
        <Link
          to="/admin/notifications"
          aria-label={unread > 0 ? `Уведомления, непрочитанных: ${unread}` : 'Уведомления'}
          className="relative -mr-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-pink-700 active:bg-pink-100"
        >
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden>
            <path
              d="M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15L6 16zM10 20a2 2 0 0 0 4 0"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          {unread > 0 && (
            <span className="absolute right-1 top-1 flex h-5 min-w-[20px] items-center justify-center rounded-full bg-danger px-1 text-[11px] font-semibold text-white">
              {unread > 99 ? '99+' : unread}
            </span>
          )}
        </Link>
      </header>
      <main
        className="flex min-h-0 flex-1 flex-col overflow-y-auto px-4"
        style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 64px)' }}
      >
        {children}
      </main>
      <TabBar tabs={TABS} />
    </div>
  );
}

/** Screens built in the next task; here only so navigation has somewhere real to go. */
function Placeholder() {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-2 py-12 text-center">
      <p className="text-muted">Этот раздел появится в следующей версии демо</p>
      <Link to="/admin" className="flex min-h-[44px] items-center px-4 font-medium text-pink-700">
        К ежедневнику
      </Link>
    </div>
  );
}
