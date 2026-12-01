import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';

const HIDE_MS = 3000;

type Show = (message: string) => void;
const ToastContext = createContext<Show>(() => {});

export function useToast(): Show {
  return useContext(ToastContext);
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [message, setMessage] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();

  const show = useCallback<Show>((m) => {
    setMessage(m);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setMessage(null), HIDE_MS);
  }, []);

  useEffect(() => () => clearTimeout(timer.current), []);

  return (
    <ToastContext.Provider value={show}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 z-50 flex justify-center px-4"
        style={{ bottom: 'calc(env(safe-area-inset-bottom) + 88px)' }}
      >
        {message && (
          <div className="rounded-2xl bg-ink px-4 py-3 text-sm text-white shadow-soft">{message}</div>
        )}
      </div>
    </ToastContext.Provider>
  );
}
