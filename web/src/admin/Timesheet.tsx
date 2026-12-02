import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { addDays, formatDate, mondayOf, nowMoscow } from '../../../shared/time';
import type { Booking } from '../../../shared/types';
import { api, type AdminWeek } from '../api';
import { Button } from '../ui/Button';
import { Sheet } from '../ui/Sheet';
import { useToast } from '../ui/Toast';
import { pluralRu, useAdmin } from './adminContext';
import { presetLabel, weekLabel } from './shiftPresets';
import { ShiftSheet, type ShiftTarget } from './ShiftSheet';

/** Bookings left outside the new shifts, waiting for «Разобрать сейчас». */
interface Affected {
  count: number;
  /** One master's shift changed (vs. a whole week copied). */
  single: boolean;
}

/** Week of shifts as a list of day cards; tap a master's pill to change that shift. */
export function Timesheet() {
  const { onError } = useAdmin();
  const navigate = useNavigate();
  const toast = useToast();
  const today = nowMoscow().date;
  const [monday, setMonday] = useState(() => mondayOf(today));
  const [week, setWeek] = useState<AdminWeek | null>(null);
  const [reload, setReload] = useState(0);
  const [target, setTarget] = useState<ShiftTarget | null>(null);
  const [affected, setAffected] = useState<Affected | null>(null);
  const [copyConfirm, setCopyConfirm] = useState(false);
  const [copying, setCopying] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api.admin
      .week(monday)
      .then((w) => !cancelled && setWeek(w))
      .catch((e) => !cancelled && onError(e));
    return () => {
      cancelled = true;
    };
  }, [monday, reload, onError]);

  const refresh = useCallback(() => setReload((n) => n + 1), []);
  const shown = week?.days[0] === monday ? week : null;
  const masters = (shown?.masters ?? []).filter((m) => m.active).sort((a, b) => a.sortOrder - b.sortOrder);
  const nextMonday = addDays(monday, 7);

  const afterChange = (list: Booking[], single: boolean) => {
    refresh();
    if (list.length > 0) setAffected({ count: list.length, single });
  };

  const copy = async () => {
    setCopying(true);
    try {
      const { affected: list } = await api.admin.copyWeek(monday);
      setCopyConfirm(false);
      toast(`Табель скопирован на неделю ${weekLabel(nextMonday)}`);
      setMonday(nextMonday);
      afterChange(list, false);
    } catch (e) {
      onError(e);
    } finally {
      setCopying(false);
    }
  };

  /** Asks first only when the next week already has shifts that the copy would overwrite. */
  const startCopy = async () => {
    setCopying(true);
    try {
      const next = await api.admin.week(nextMonday);
      setCopying(false);
      if (next.shifts.length > 0) setCopyConfirm(true);
      else await copy();
    } catch (e) {
      onError(e);
      setCopying(false);
    }
  };

  return (
    <div className="flex flex-col gap-3 pb-4">
      <div className="flex items-center justify-between gap-2 rounded-2xl border border-pink-100 bg-white">
        <WeekArrow label="Предыдущая неделя" onClick={() => setMonday(addDays(monday, -7))} dir="‹" />
        <span className="text-base font-semibold tabular-nums">неделя {weekLabel(monday)}</span>
        <WeekArrow label="Следующая неделя" onClick={() => setMonday(nextMonday)} dir="›" />
      </div>

      {shown && shown.replacementCount > 0 && (
        <button
          type="button"
          onClick={() => navigate('/admin/replacements')}
          className="flex min-h-[48px] items-center justify-between gap-2 rounded-2xl bg-danger px-4 text-left text-sm font-semibold text-white active:opacity-90"
        >
          <span>
            {shown.replacementCount}{' '}
            {pluralRu(shown.replacementCount, 'запись требует', 'записи требуют', 'записей требуют')} замены
          </span>
          <span aria-hidden>›</span>
        </button>
      )}

      {!shown ? (
        <p className="py-10 text-center text-muted">Загружаем неделю…</p>
      ) : (
        <>
          {shown.days.map((date) => (
            <section
              key={date}
              className={`rounded-3xl border bg-white px-3 py-3 ${date === today ? 'border-pink-300' : 'border-pink-100'}`}
            >
              <h2 className="mb-2 flex items-baseline gap-2 px-1 text-base font-semibold">
                {formatDate(date)}
                {date === today && <span className="text-xs font-medium text-pink-700">сегодня</span>}
              </h2>
              <div className="grid grid-cols-2 gap-2">
                {masters.map((m) => {
                  const shift = shown.shifts.find((s) => s.masterId === m.id && s.date === date) ?? null;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setTarget({ master: m, date, shift })}
                      className={`flex min-h-[52px] min-w-0 flex-col items-start justify-center rounded-2xl border px-3 py-1.5 text-left active:brightness-95 ${
                        shift ? 'border-pink-200 bg-pink-100' : 'border-pink-100 bg-pink-50/60'
                      }`}
                    >
                      <span className="w-full truncate text-sm font-semibold">{m.name}</span>
                      <span className={`w-full truncate text-sm tabular-nums ${shift ? 'text-pink-700' : 'text-muted'}`}>
                        {presetLabel(shift)}
                      </span>
                    </button>
                  );
                })}
              </div>
              {(shown.warnings[date] ?? []).map((w, i) => (
                <p key={i} className="mt-2 rounded-2xl bg-pink-50 px-3 py-2 text-sm text-pink-700">
                  ⚠ {w.text}
                </p>
              ))}
            </section>
          ))}
          <Button full variant="secondary" disabled={copying} onClick={startCopy}>
            {copying ? 'Копируем…' : 'Скопировать на следующую неделю'}
          </Button>
        </>
      )}

      <ShiftSheet
        target={target}
        onClose={() => setTarget(null)}
        onSaved={(list) => {
          setTarget(null);
          afterChange(list, true);
        }}
      />

      <Sheet open={copyConfirm} onClose={() => !copying && setCopyConfirm(false)} title="Перезаписать следующую неделю?">
        <div className="flex flex-col gap-4">
          <p className="text-base">
            На неделе {weekLabel(nextMonday)} уже есть смены. Они будут заменены табелем недели {weekLabel(monday)}.
          </p>
          <div className="flex flex-col gap-2">
            <Button full disabled={copying} onClick={copy}>
              {copying ? 'Копируем…' : 'Да, скопировать'}
            </Button>
            <Button full variant="secondary" disabled={copying} onClick={() => setCopyConfirm(false)}>
              Не копировать
            </Button>
          </div>
        </div>
      </Sheet>

      <Sheet open={affected !== null} onClose={() => setAffected(null)} title="Нужна замена мастера">
        {affected && (
          <div className="flex flex-col gap-4">
            <p className="text-base">
              {affected.single ? 'У мастера ' : 'На этой неделе '}
              {affected.count} {pluralRu(affected.count, 'запись', 'записи', 'записей')} вне смены. Они остаются в
              ежедневнике с красной рамкой, пока вы их не разберёте.
            </p>
            <div className="flex flex-col gap-2">
              <Button full onClick={() => navigate('/admin/replacements')}>
                Разобрать сейчас
              </Button>
              <Button full variant="secondary" onClick={() => setAffected(null)}>
                Позже
              </Button>
            </div>
          </div>
        )}
      </Sheet>
    </div>
  );
}

function WeekArrow({ label, dir, onClick }: { label: string; dir: string; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl text-2xl text-pink-700 active:bg-pink-100"
    >
      {dir}
    </button>
  );
}
