import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { formatDate, formatTime } from '../../../shared/time';
import type { Booking, Master, Shift } from '../../../shared/types';
import { api, type Replacement } from '../api';
import { Button } from '../ui/Button';
import { Sheet } from '../ui/Sheet';
import { useToast } from '../ui/Toast';
import { NOTIFIED, pluralRu, useAdmin } from './adminContext';
import { BookingSheet } from './BookingSheet';
import { zonesShort } from './Diary';
import { offShift } from './offShift';

/** Bookings whose master is no longer on shift: move each to a free master or cancel it (spec 5.8). */
export function Replacements() {
  const { onError } = useAdmin();
  const toast = useToast();
  const [items, setItems] = useState<Replacement[] | null>(null);
  const [masters, setMasters] = useState<Master[]>([]);
  /** Shifts of every date in the list, to tell who of a booking's masters is off shift. */
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState(false);
  const [bulkTo, setBulkTo] = useState<number | null>(null);
  const [cancelling, setCancelling] = useState<Booking | null>(null);
  const [details, setDetails] = useState<Booking | null>(null);
  /** The last load failed (the toast already said why). */
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setFailed(false);
    Promise.all([api.admin.replacements(), api.admin.masters()])
      .then(async ([list, ms]) => {
        const dates = [...new Set(list.map((i) => i.booking.date))];
        const days = await Promise.all(dates.map((d) => api.admin.day(d)));
        if (cancelled) return;
        setShifts(days.flatMap((d) => d.shifts));
        setItems(list);
        setMasters(ms);
      })
      .catch((e) => {
        if (cancelled) return;
        onError(e);
        // a failed first load shows an error with a retry instead of «Загружаем…» forever;
        // a failed refetch keeps the list already on screen
        setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [reload, onError]);

  const refresh = useCallback(() => setReload((n) => n + 1), []);
  const active = masters.filter((m) => m.active).sort((a, b) => a.sortOrder - b.sortOrder);
  const nameOf = (id: number) => masters.find((m) => m.id === id)?.name ?? `Мастер #${id}`;
  const bulkMaster = active.find((m) => m.id === bulkTo) ?? active[0] ?? null;
  const kindOf = (b: Booking) => offShift(b, shifts, nameOf);
  // a booking short of only its second master keeps its main master, so a bulk move skips it
  const movable = (items ?? []).filter((i) => kindOf(i.booking).kind === 'primary');
  const secondOnly = (items?.length ?? 0) - movable.length;

  /** Runs one action, then always refetches: the list changes after every move or cancel. */
  const run = async (action: () => Promise<string>) => {
    setBusy(true);
    try {
      toast(await action());
    } catch (e) {
      onError(e);
    } finally {
      setBusy(false);
      refresh();
    }
  };

  const moveTo = (b: Booking, masterId: number) =>
    run(async () => {
      await api.admin.reassign(b.id, { masterId });
      return NOTIFIED;
    });

  const moveAll = () =>
    bulkMaster &&
    movable.length > 0 &&
    run(async () => {
      const r = await api.admin.bulkReassign(
        movable.map((i) => i.booking.id),
        bulkMaster.id,
      );
      return `Переведено: ${r.moved.length}, не удалось: ${r.skipped.length}`;
    });

  if (items === null && failed)
    return (
      <div className="mt-4 flex flex-col items-center gap-3 rounded-2xl bg-pink-50 px-4 py-8 text-center">
        <p className="text-base font-medium">Не удалось загрузить список замен</p>
        <Button variant="secondary" onClick={refresh}>
          Попробовать снова
        </Button>
      </div>
    );

  if (items === null) return <p className="py-10 text-center text-muted">Загружаем…</p>;

  if (items.length === 0)
    return (
      <div className="mt-4 flex flex-col items-center gap-2 rounded-2xl bg-pink-50 px-4 py-8 text-center">
        <p className="text-base font-medium text-ok">Все записи распределены</p>
        <Link to="/admin" className="flex min-h-[44px] items-center px-4 font-medium text-pink-700">
          К ежедневнику
        </Link>
      </div>
    );

  const dates = [...new Set(items.map((i) => i.booking.date))].sort();

  return (
    <div className="flex flex-col gap-4 pb-4">
      <section className="flex flex-col gap-2 rounded-3xl border border-pink-100 bg-white px-4 py-3">
        <label htmlFor="bulk-master" className="text-sm text-muted">
          Перевести всех к одному мастеру. Те записи, где он занят, останутся в списке
        </label>
        <select
          id="bulk-master"
          value={bulkMaster?.id ?? ''}
          onChange={(e) => setBulkTo(Number(e.target.value))}
          className="min-h-[48px] w-full rounded-2xl border border-pink-200 bg-white px-3 text-base text-ink"
        >
          {active.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </select>
        <Button full disabled={busy || !bulkMaster || movable.length === 0} onClick={moveAll}>
          {bulkMaster ? `Перевести всех к ${bulkMaster.name}` : 'Перевести всех'}
        </Button>
        {secondOnly > 0 && (
          <p className="text-sm text-muted">
            Не переводятся: {secondOnly} {pluralRu(secondOnly, 'запись', 'записи', 'записей')}, где нужен только второй
            мастер. Выберите его в карточке записи.
          </p>
        )}
      </section>

      {dates.map((date) => (
        <section key={date} className="flex flex-col gap-2">
          <h2 className="px-1 text-base font-semibold">{formatDate(date)}</h2>
          {items
            .filter((i) => i.booking.date === date)
            .sort((x, y) => x.booking.startMin - y.booking.startMin)
            .map(({ booking: b, candidates }) => {
              const off = kindOf(b);
              return (
              <article key={b.id} className="flex flex-col gap-3 rounded-3xl border-2 border-danger/60 bg-white px-4 py-3">
                <button type="button" onClick={() => setDetails(b)} className="flex min-h-[44px] flex-col items-start text-left">
                  <span className="text-sm font-semibold tabular-nums text-pink-700">
                    {formatTime(b.startMin)}–{formatTime(b.startMin + b.durationMin)}
                  </span>
                  <span className="text-base font-semibold">{b.clientName}</span>
                  <span className="text-sm text-muted">
                    {nameOf(b.masterId)}
                    {b.secondMasterId !== null && ` + ${nameOf(b.secondMasterId)} · в 4 руки`}
                    {b.zones.length > 0 && ` · ${zonesShort(b.zones)}`}
                  </span>
                  {off.label && <span className="text-sm font-medium text-danger">{off.label}</span>}
                </button>
                {off.kind === 'second' ? (
                  <>
                    <p className="text-sm text-muted">Нет свободного второго мастера</p>
                    <Button full variant="secondary" disabled={busy} onClick={() => setDetails(b)}>
                      Выбрать второго мастера
                    </Button>
                  </>
                ) : candidates.length === 0 ? (
                  <p className="text-sm text-muted">Свободных мастеров на это время нет</p>
                ) : (
                  <div className="flex flex-col gap-2">
                    {candidates.map((id) => (
                      <Button key={id} full variant="secondary" disabled={busy} onClick={() => moveTo(b, id)}>
                        Перевести к {nameOf(id)}
                      </Button>
                    ))}
                  </div>
                )}
                <Button full variant="danger" disabled={busy} onClick={() => setCancelling(b)}>
                  Отменить
                </Button>
              </article>
              );
            })}
        </section>
      ))}

      <Sheet open={cancelling !== null} onClose={() => !busy && setCancelling(null)} title="Отменить запись?">
        {cancelling && (
          <div className="flex flex-col gap-4">
            <p className="text-base">
              {cancelling.clientName}, {formatDate(cancelling.date)}, {formatTime(cancelling.startMin)}. Клиентка получит
              уведомление, что запись отменена салоном.
            </p>
            <div className="flex flex-col gap-2">
              <Button
                full
                variant="danger"
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    await api.admin.cancel(cancelling.id);
                    setCancelling(null);
                    return NOTIFIED;
                  })
                }
              >
                {busy ? 'Отменяем…' : 'Да, отменить запись'}
              </Button>
              <Button full variant="secondary" disabled={busy} onClick={() => setCancelling(null)}>
                Не отменять
              </Button>
            </div>
          </div>
        )}
      </Sheet>

      <BookingSheet
        booking={details}
        alert="replacement"
        masters={masters}
        onClose={() => {
          setDetails(null);
          refresh();
        }}
        onChanged={refresh}
      />
    </div>
  );
}
