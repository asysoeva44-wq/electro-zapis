import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { formatDate, formatDuration, formatTime, normalizePhone, nowMoscow } from '../../../shared/time';
import { api, ApiError, type MyBooking, type MyBookings as MyData } from '../api';
import { useTelegramBack } from '../telegram';
import { Button } from '../ui/Button';
import { DemoBanner } from '../ui/DemoBanner';
import { Sheet } from '../ui/Sheet';
import { useToast } from '../ui/Toast';
import { BackArrow, Page } from './layout';
import { formatPhoneInput, loadLastPhone, saveLastPhone } from './phone';
import { PhoneInput } from './PhoneInput';
import { zoneLabels } from './steps/Done';

const errorText = (e: unknown) => (e instanceof ApiError ? e.message : 'Что-то пошло не так');

const STATUS_LABEL: Record<string, string> = {
  cancelled_salon: 'Запись отменена салоном',
  cancelled_client: 'Вы отменили запись',
};

function isUpcoming(b: MyBooking, now: { date: string; minutes: number }): boolean {
  return b.date > now.date || (b.date === now.date && b.startMin >= now.minutes);
}

function formatStamp(iso: string): string {
  const t = nowMoscow(new Date(iso));
  return `${formatDate(t.date)}, ${formatTime(t.minutes)}`;
}

export function MyBookings() {
  const navigate = useNavigate();
  const toast = useToast();
  const [phone, setPhone] = useState(() => formatPhoneInput(loadLastPhone()));
  /** Normalized phone whose records are shown; null = phone form. */
  const [shownPhone, setShownPhone] = useState<string | null>(null);
  const [data, setData] = useState<MyData | null>(null);
  const [loading, setLoading] = useState(false);
  const [tab, setTab] = useState<'bookings' | 'notifications'>('bookings');
  const [toCancel, setToCancel] = useState<MyBooking | null>(null);
  const [cancelling, setCancelling] = useState(false);

  const load = useCallback(
    async (normalized: string) => {
      setLoading(true);
      try {
        const d = await api.public.my(normalized);
        setData(d);
        setShownPhone(normalized);
        saveLastPhone(normalized);
      } catch (e) {
        toast(errorText(e));
      } finally {
        setLoading(false);
      }
    },
    [toast],
  );

  // came here with a known phone (e.g. right after booking) — show the records straight away
  useEffect(() => {
    const p = normalizePhone(loadLastPhone());
    if (p) void load(p);
  }, [load]);

  const goHome = useCallback(() => navigate('/'), [navigate]);
  useTelegramBack(goHome);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const p = normalizePhone(phone);
    if (p) void load(p);
  };

  const confirmCancel = async () => {
    if (!toCancel || !shownPhone) return;
    setCancelling(true);
    try {
      await api.public.cancel(toCancel.id, shownPhone);
      setToCancel(null);
      toast('Запись отменена');
      await load(shownPhone);
    } catch (e) {
      toast(errorText(e));
    } finally {
      setCancelling(false);
    }
  };

  const now = nowMoscow();
  const bookings = data?.bookings ?? [];
  const upcoming = bookings
    .filter((b) => isUpcoming(b, now))
    .sort((a, b) => a.date.localeCompare(b.date) || a.startMin - b.startMin);
  const past = bookings.filter((b) => !isUpcoming(b, now)); // server sends newest first
  const notifications = [...(data?.notifications ?? [])].sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return (
    <Page>
      <div className="-mx-4">
        <DemoBanner />
      </div>
      <header className="flex min-h-[44px] items-center gap-1 pt-2">
        <BackArrow onClick={goHome} />
        <h1 className="text-2xl font-semibold">Мои записи</h1>
      </header>

      {shownPhone === null ? (
        <form onSubmit={submit} className="mt-6 flex flex-col gap-4">
          <label htmlFor="my-phone" className="text-sm text-muted">
            Введите телефон, который указывали при записи
          </label>
          <PhoneInput id="my-phone" value={phone} onChange={setPhone} />
          <Button type="submit" full disabled={normalizePhone(phone) === null || loading}>
            {loading ? 'Загружаем…' : 'Показать записи'}
          </Button>
        </form>
      ) : (
        <>
          <div className="mt-2 flex items-center justify-between gap-2 text-sm text-muted">
            <span>{formatPhoneInput(shownPhone)}</span>
            <button
              type="button"
              className="min-h-[44px] px-2 font-medium text-pink-700"
              onClick={() => {
                setShownPhone(null);
                setData(null);
              }}
            >
              Другой номер
            </button>
          </div>

          <div role="tablist" className="mt-2 grid grid-cols-2 gap-1 rounded-2xl bg-pink-100 p-1">
            {(
              [
                ['bookings', 'Записи'],
                ['notifications', 'Уведомления'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                onClick={() => setTab(id)}
                className={`min-h-[44px] rounded-xl text-sm font-semibold transition-colors ${
                  tab === id ? 'bg-white text-ink shadow-soft' : 'text-pink-700'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {tab === 'bookings' ? (
            bookings.length === 0 ? (
              <div className="mt-10 flex flex-col items-center gap-4 text-center">
                <p className="text-muted">Записей пока нет</p>
                <Button onClick={() => navigate('/book')}>Записаться</Button>
              </div>
            ) : (
              <div className="mt-6 flex flex-col gap-6">
                {upcoming.length > 0 && (
                  <section className="flex flex-col gap-3">
                    <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">Предстоящие</h2>
                    {upcoming.map((b) => (
                      <BookingCard key={b.id} booking={b} onCancel={b.status === 'active' ? () => setToCancel(b) : undefined} />
                    ))}
                  </section>
                )}
                {past.length > 0 && (
                  <section className="flex flex-col gap-3">
                    <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">Прошедшие</h2>
                    {past.map((b) => (
                      <BookingCard key={b.id} booking={b} muted />
                    ))}
                  </section>
                )}
              </div>
            )
          ) : notifications.length === 0 ? (
            <p className="mt-10 text-center text-muted">Уведомлений пока нет</p>
          ) : (
            <ul className="mt-6 flex flex-col gap-3">
              {notifications.map((n) => (
                <li key={n.id} className="rounded-3xl border border-pink-100 bg-white px-4 py-3">
                  <p className="text-xs text-muted">{formatStamp(n.createdAt)}</p>
                  <p className="mt-1 whitespace-pre-line text-sm">{n.text}</p>
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      <Sheet open={toCancel !== null} onClose={() => setToCancel(null)} title="Отменить запись?">
        {toCancel && (
          <div className="flex flex-col gap-4">
            <p className="text-sm text-muted">
              {formatDate(toCancel.date)}, {formatTime(toCancel.startMin)} · {toCancel.masterName}
            </p>
            <Button full variant="danger" disabled={cancelling} onClick={confirmCancel}>
              {cancelling ? 'Отменяем…' : 'Да, отменить'}
            </Button>
            <Button full variant="secondary" onClick={() => setToCancel(null)}>
              Не отменять
            </Button>
          </div>
        )}
      </Sheet>
    </Page>
  );
}

function BookingCard({ booking: b, onCancel, muted = false }: { booking: MyBooking; onCancel?: () => void; muted?: boolean }) {
  const cancelled = STATUS_LABEL[b.status];
  return (
    <article
      className={`rounded-3xl border bg-white px-4 py-4 ${cancelled ? 'border-danger/30' : 'border-pink-100'} ${
        muted && !cancelled ? 'opacity-70' : ''
      }`}
    >
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-base font-semibold">{formatDate(b.date)}</p>
        <p className="text-base font-semibold tabular-nums">
          {formatTime(b.startMin)} – {formatTime(b.startMin + b.durationMin)}
        </p>
      </div>
      {cancelled && <p className="mt-1 text-sm font-medium text-danger">{cancelled}</p>}
      <p className="mt-2 text-sm">{b.masterName}</p>
      {b.secondMasterId !== null && (
        <p className="text-sm text-muted">В 4 руки{b.secondMasterName ? ` · второй мастер — ${b.secondMasterName}` : ''}</p>
      )}
      <p className="mt-1 text-sm text-muted">
        {zoneLabels(b.zones)} · {formatDuration(b.durationMin)}
      </p>
      {onCancel && (
        <Button variant="danger" className="mt-4 w-full" onClick={onCancel}>
          Отменить
        </Button>
      )}
    </article>
  );
}
