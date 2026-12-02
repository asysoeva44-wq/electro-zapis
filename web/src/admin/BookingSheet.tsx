import { useEffect, useState } from 'react';
import { formatDate, formatDuration, formatTime } from '../../../shared/time';
import type { Booking, Master } from '../../../shared/types';
import { api, type CheckResult } from '../api';
import { zoneLabels } from '../client/steps/Done';
import { Button } from '../ui/Button';
import { Sheet } from '../ui/Sheet';
import { useToast } from '../ui/Toast';
import { NOTIFIED, useAdmin } from './adminContext';
import { ALERT_TEXT, type BlockAlert } from './diaryLayout';

const STATUS_TEXT: Record<Booking['status'], string> = {
  active: 'Активна',
  cancelled_salon: 'Отменена салоном',
  cancelled_client: 'Отменена клиенткой',
};

type Mode = 'details' | 'cancel' | 'primary' | 'second';

interface Props {
  /** null = closed */
  booking: Booking | null;
  alert: BlockAlert;
  masters: Master[];
  onClose: () => void;
  /** Called after a successful change so the diary reloads. */
  onChanged: () => void;
}

/** Bottom sheet with a booking's details and the salon's actions on it. */
export function BookingSheet({ booking, alert, masters, onClose, onChanged }: Props) {
  const [mode, setMode] = useState<Mode>('details');
  useEffect(() => setMode('details'), [booking?.id]);

  const title =
    mode === 'cancel'
      ? 'Отменить запись?'
      : mode === 'primary'
        ? 'Сменить мастера'
        : mode === 'second'
          ? booking?.secondMasterId == null
            ? 'Назначить второго мастера'
            : 'Сменить второго мастера'
          : 'Запись';
  return (
    <Sheet open={booking !== null} onClose={onClose} title={title}>
      {booking && mode === 'details' && (
        <Details booking={booking} alert={alert} masters={masters} onMode={setMode} />
      )}
      {booking && mode === 'cancel' && (
        <CancelConfirm
          booking={booking}
          onBack={() => setMode('details')}
          onDone={() => {
            onClose();
            onChanged();
          }}
        />
      )}
      {booking && (mode === 'primary' || mode === 'second') && (
        <MasterPicker
          booking={booking}
          masters={masters}
          role={mode}
          onBack={() => setMode('details')}
          onDone={() => {
            onClose();
            onChanged();
          }}
        />
      )}
    </Sheet>
  );
}

const nameOf = (masters: Master[], id: number | null) =>
  id === null ? '' : (masters.find((m) => m.id === id)?.name ?? `Мастер #${id}`);

function Details({
  booking: b,
  alert,
  masters,
  onMode,
}: {
  booking: Booking;
  alert: BlockAlert;
  masters: Master[];
  onMode: (m: Mode) => void;
}) {
  const fourHands = b.secondMasterId !== null;
  const rows: [string, string][] = [
    ['Дата', formatDate(b.date)],
    ['Время', `${formatTime(b.startMin)} – ${formatTime(b.startMin + b.durationMin)}`],
    ['Длительность', formatDuration(b.durationMin)],
    ['Зоны', zoneLabels(b.zones) || '—'],
    ['Мастер', nameOf(masters, b.masterId)],
  ];
  if (fourHands) rows.push(['Второй мастер', `${nameOf(masters, b.secondMasterId)} · в 4 руки`]);
  rows.push(['Источник', b.source === 'client' ? 'Клиентка записалась сама' : 'Записано вручную']);
  rows.push(['Статус', STATUS_TEXT[b.status]]);
  if (b.adminComment) rows.push(['Комментарий', b.adminComment]);

  return (
    <div className="flex flex-col gap-4">
      {alert && (
        <p className="rounded-2xl border-2 border-danger bg-danger/5 px-4 py-2.5 text-sm font-medium text-danger">
          {ALERT_TEXT[alert]}
        </p>
      )}
      <div className="rounded-3xl border border-pink-100 bg-white px-4 py-3 shadow-soft">
        <p className="text-lg font-semibold">{b.clientName}</p>
        <a
          href={`tel:${b.clientPhone}`}
          className="mt-1 inline-flex min-h-[44px] items-center gap-2 font-medium text-pink-700 underline-offset-2 active:underline"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden>
            <path
              d="M5 4h3l2 5-2.5 1.5a11 11 0 0 0 6 6L15 14l5 2v3a1 1 0 0 1-1 1A16 16 0 0 1 4 5a1 1 0 0 1 1-1z"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinejoin="round"
            />
          </svg>
          {formatPhone(b.clientPhone)}
        </a>
      </div>
      <dl className="divide-y divide-pink-100 rounded-3xl border border-pink-100 bg-white px-4">
        {rows.map(([k, v]) => (
          <div key={k} className="flex gap-4 py-2.5">
            <dt className="w-28 shrink-0 text-sm text-muted">{k}</dt>
            <dd className="min-w-0 flex-1 text-sm font-medium">{v}</dd>
          </div>
        ))}
      </dl>
      {b.status === 'active' && (
        <div className="flex flex-col gap-2">
          <Button full variant="secondary" onClick={() => onMode('primary')}>
            Сменить мастера
          </Button>
          {/* also for a forced four-hands booking saved while no second master was free */}
          <Button full variant="secondary" onClick={() => onMode('second')}>
            {fourHands ? 'Сменить второго мастера' : 'Назначить второго мастера'}
          </Button>
          <Button full variant="danger" onClick={() => onMode('cancel')}>
            Отменить запись
          </Button>
        </div>
      )}
    </div>
  );
}

/** +79640119119 -> +7 (964) 011-91-19 */
function formatPhone(p: string): string {
  const m = /^\+7(\d{3})(\d{3})(\d{2})(\d{2})$/.exec(p);
  return m ? `+7 (${m[1]}) ${m[2]}-${m[3]}-${m[4]}` : p;
}

function CancelConfirm({ booking: b, onBack, onDone }: { booking: Booking; onBack: () => void; onDone: () => void }) {
  const { onError } = useAdmin();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const cancel = async () => {
    setBusy(true);
    try {
      await api.admin.cancel(b.id);
      toast(NOTIFIED);
      onDone();
    } catch (e) {
      onError(e);
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-col gap-4">
      <p className="text-base">
        {b.clientName}, {formatDate(b.date)}, {formatTime(b.startMin)}. Клиентка получит уведомление, что запись отменена
        салоном.
      </p>
      <div className="flex flex-col gap-2">
        <Button full variant="danger" disabled={busy} onClick={cancel}>
          {busy ? 'Отменяем…' : 'Да, отменить запись'}
        </Button>
        <Button full variant="secondary" disabled={busy} onClick={onBack}>
          Не отменять
        </Button>
      </div>
    </div>
  );
}

interface Candidate {
  master: Master;
  /** null while checking */
  result: CheckResult | null;
}

function MasterPicker({
  booking: b,
  masters,
  role,
  onBack,
  onDone,
}: {
  booking: Booking;
  masters: Master[];
  role: 'primary' | 'second';
  onBack: () => void;
  onDone: () => void;
}) {
  const { onError } = useAdmin();
  const toast = useToast();
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [busyId, setBusyId] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    const needsMale = b.zones.includes('male');
    const list = masters
      .filter((m) => m.active && m.id !== b.masterId && m.id !== b.secondMasterId)
      .filter((m) => role === 'second' || !needsMale || m.doesMale)
      .sort((x, y) => x.sortOrder - y.sortOrder);
    setCandidates(list.map((master) => ({ master, result: null })));
    const base = { date: b.date, startMin: b.startMin, durationMin: b.durationMin, excludeBookingId: b.id };
    list.forEach((m) => {
      const req =
        role === 'primary'
          ? { ...base, masterId: m.id, fourHands: b.secondMasterId !== null, secondMasterId: b.secondMasterId ?? undefined }
          : { ...base, masterId: b.masterId, fourHands: true, secondMasterId: m.id };
      api.admin
        .check(req)
        .then((result) => {
          if (cancelled) return;
          setCandidates((cs) => cs.map((c) => (c.master.id === m.id ? { ...c, result } : c)));
        })
        .catch((e) => !cancelled && onError(e));
    });
    return () => {
      cancelled = true;
    };
  }, [b, masters, role, onError]);

  const choose = async (m: Master, force: boolean) => {
    setBusyId(m.id);
    try {
      await api.admin.reassign(b.id, role === 'primary' ? { masterId: m.id, force } : { secondMasterId: m.id, force });
      toast(role === 'primary' ? NOTIFIED : `Второй мастер — ${m.name}`);
      onDone();
    } catch (e) {
      onError(e);
      setBusyId(null);
    }
  };

  // free first, then still-checking, then busy; stable within each group
  const rank = (c: Candidate) => (c.result === null ? 1 : c.result.ok ? 0 : 2);
  const sorted = [...candidates].sort((x, y) => rank(x) - rank(y));

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted">
        {formatDate(b.date)}, {formatTime(b.startMin)}–{formatTime(b.startMin + b.durationMin)} · {b.clientName}
      </p>
      {sorted.length === 0 && <p className="py-4 text-center text-muted">Других мастеров нет</p>}
      <ul className="flex flex-col gap-2">
        {sorted.map(({ master: m, result }) => (
          <li key={m.id} className="rounded-2xl border border-pink-100 bg-white">
            {result?.ok ? (
              <button
                type="button"
                disabled={busyId !== null}
                onClick={() => choose(m, false)}
                className="flex min-h-[52px] w-full items-center justify-between gap-2 rounded-2xl px-4 text-left active:bg-pink-50 disabled:opacity-60"
              >
                <span className="font-semibold">{m.name}</span>
                <span className="text-sm font-medium text-ok">{busyId === m.id ? 'Сохраняем…' : 'свободен'}</span>
              </button>
            ) : (
              <div className="flex items-center gap-3 px-4 py-2">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">{m.name}</p>
                  <p className="text-sm text-danger">
                    {result === null ? <span className="text-muted">Проверяем…</span> : result.violations.map((v) => v.message).join(' · ')}
                  </p>
                </div>
                {result && (
                  <button
                    type="button"
                    disabled={busyId !== null}
                    onClick={() => choose(m, true)}
                    className="min-h-[44px] shrink-0 rounded-xl border border-danger/40 px-3 text-sm font-semibold text-danger active:bg-danger/10 disabled:opacity-60"
                  >
                    {busyId === m.id ? '…' : 'Всё равно'}
                  </button>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
      <Button full variant="secondary" onClick={onBack}>
        Назад
      </Button>
    </div>
  );
}
