import { useState } from 'react';
import { api, ApiError } from '../api';

const PIN_LENGTH = 4;
const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'del'];

/** PIN pad screen. Calls `onSuccess(pin)` once the server accepts the PIN. */
export function Login({ onSuccess }: { onSuccess: (pin: string) => void }) {
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  const submit = async (value: string) => {
    setChecking(true);
    try {
      await api.admin.login(value);
      onSuccess(value);
    } catch (e) {
      setError(e instanceof ApiError && e.status === 401 ? 'Неверный PIN' : e instanceof ApiError ? e.message : 'Что-то пошло не так');
      setPin('');
    } finally {
      setChecking(false);
    }
  };

  const press = (key: string) => {
    if (checking) return;
    setError(null);
    if (key === 'del') return setPin((p) => p.slice(0, -1));
    if (pin.length >= PIN_LENGTH) return;
    const next = pin + key;
    setPin(next);
    if (next.length === PIN_LENGTH) void submit(next);
  };

  return (
    <div
      className="mx-auto flex min-h-[100dvh] w-full max-w-[480px] flex-col items-center justify-center px-6"
      style={{ paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'calc(env(safe-area-inset-bottom) + 24px)' }}
    >
      <h1
        className="font-serif text-[32px] font-normal leading-none tracking-[0.3em] text-pink-700"
        style={{ marginRight: '-0.3em' }}
      >
        ELECTRO
      </h1>
      <p className="mt-3 text-base text-ink">Вход для салона</p>

      <div className="mt-8 flex gap-4" aria-label={`Введено цифр: ${pin.length} из ${PIN_LENGTH}`} role="status">
        {Array.from({ length: PIN_LENGTH }, (_, i) => (
          <span
            key={i}
            className={`h-4 w-4 rounded-full border-2 transition-colors ${
              error ? 'border-danger' : i < pin.length ? 'border-pink-500 bg-pink-500' : 'border-pink-300'
            }`}
          />
        ))}
      </div>
      <p className="mt-3 h-5 text-sm text-danger" aria-live="polite">
        {error ?? (checking ? <span className="text-muted">Проверяем…</span> : '')}
      </p>

      <div className="mt-4 grid grid-cols-3 gap-4">
        {KEYS.map((k, i) =>
          k === '' ? (
            <span key={i} />
          ) : (
            <button
              key={i}
              type="button"
              onClick={() => press(k)}
              aria-label={k === 'del' ? 'Стереть' : k}
              className={`flex h-[76px] w-[76px] items-center justify-center rounded-full text-[28px] font-medium transition-colors ${
                k === 'del' ? 'text-pink-700 active:bg-pink-100' : 'bg-white text-ink shadow-soft active:bg-pink-100'
              }`}
            >
              {k === 'del' ? (
                <svg width="28" height="28" viewBox="0 0 24 24" fill="none" aria-hidden>
                  <path
                    d="M9 5h11a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H9l-6-7 6-7zM12 9l6 6M18 9l-6 6"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              ) : (
                k
              )}
            </button>
          ),
        )}
      </div>

      <p className="mt-8 rounded-full bg-pink-100 px-4 py-1.5 text-xs text-pink-700">Демо-PIN: 1234 (если не меняли)</p>
    </div>
  );
}
