import { useState } from 'react';
import { formatDate, formatTime } from '../../../shared/time';
import type { Booking, Master, Shift } from '../../../shared/types';
import { api } from '../api';
import { Button } from '../ui/Button';
import { Sheet } from '../ui/Sheet';
import { useAdmin } from './adminContext';
import { halfHourOptions, presetLabel, SHIFT_PRESETS } from './shiftPresets';

const selectClass =
  'min-h-[48px] w-full rounded-2xl border border-pink-200 bg-white px-3 text-base text-ink focus:border-pink-500 focus:outline-none';

export interface ShiftTarget {
  master: Master;
  date: string;
  shift: Shift | null;
}

interface Props {
  /** null = closed */
  target: ShiftTarget | null;
  onClose: () => void;
  /** Called after the shift is saved, with the bookings left outside it. */
  onSaved: (affected: Booking[]) => void;
}

/** Bottom sheet to set one master's shift on one day: quick presets, a custom interval, or a day off. */
export function ShiftSheet({ target, onClose, onSaved }: Props) {
  return (
    <Sheet
      open={target !== null}
      onClose={onClose}
      title={target ? `${target.master.name}, ${formatDate(target.date)}` : undefined}
    >
      {target && <ShiftForm key={`${target.master.id}|${target.date}`} target={target} onSaved={onSaved} />}
    </Sheet>
  );
}

function ShiftForm({ target, onSaved }: { target: ShiftTarget; onSaved: (affected: Booking[]) => void }) {
  const { settings, onError } = useAdmin();
  const { openMin, closeMin } = settings;
  const { master, date, shift } = target;
  // a shift saved before the salon hours changed may lie outside them; the selects only offer salon hours
  const clamp = (m: number, lo: number, hi: number) => Math.min(Math.max(m, lo), hi);
  const [start, setStart] = useState(() => clamp(shift?.startMin ?? openMin, openMin, closeMin - 30));
  const [end, setEnd] = useState(() => clamp(shift?.endMin ?? closeMin, openMin + 30, closeMin));
  const [busy, setBusy] = useState(false);

  const presets = SHIFT_PRESETS.filter((p) => p.startMin >= openMin && p.endMin <= closeMin);
  const isCurrent = (s: number, e: number) => shift?.startMin === s && shift?.endMin === e;
  const invalid = end <= start;

  const save = async (next: { startMin: number; endMin: number } | null) => {
    setBusy(true);
    try {
      const { affected } = next
        ? await api.admin.setShift({ masterId: master.id, date, ...next })
        : await api.admin.removeShift(master.id, date);
      onSaved(affected);
    } catch (e) {
      onError(e);
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted">
        Сейчас: <span className="font-medium text-ink">{presetLabel(shift)}</span>
      </p>

      <div className="grid grid-cols-2 gap-2">
        {presets.map((p) => (
          <PresetButton
            key={p.label}
            current={isCurrent(p.startMin, p.endMin)}
            disabled={busy}
            onClick={() => save({ startMin: p.startMin, endMin: p.endMin })}
          >
            {p.label}
          </PresetButton>
        ))}
        <PresetButton current={shift === null} disabled={busy} onClick={() => save(null)}>
          Выходной
        </PresetButton>
      </div>

      <fieldset className="flex flex-col gap-3 rounded-3xl border border-pink-100 bg-white px-4 py-3">
        <legend className="px-1 text-sm font-semibold">Свой интервал</legend>
        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1 text-sm text-muted">
            С
            <select
              className={selectClass}
              value={start}
              onChange={(e) => setStart(Number(e.target.value))}
            >
              {halfHourOptions(openMin, closeMin - 30).map((m) => (
                <option key={m} value={m}>
                  {formatTime(m)}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm text-muted">
            До
            <select className={selectClass} value={end} onChange={(e) => setEnd(Number(e.target.value))}>
              {halfHourOptions(openMin + 30, closeMin).map((m) => (
                <option key={m} value={m}>
                  {formatTime(m)}
                </option>
              ))}
            </select>
          </label>
        </div>
        {invalid && <p className="text-sm text-danger">Конец смены должен быть позже начала</p>}
        <Button
          full
          disabled={busy || invalid}
          onClick={() => save({ startMin: start, endMin: end })}
        >
          {busy ? 'Сохраняем…' : `Сохранить ${formatTime(start)}–${formatTime(end)}`}
        </Button>
      </fieldset>
    </div>
  );
}

function PresetButton({
  current,
  disabled,
  onClick,
  children,
}: {
  current: boolean;
  disabled: boolean;
  onClick: () => void;
  children: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={current}
      disabled={disabled}
      onClick={onClick}
      className={`min-h-[52px] rounded-2xl border text-base font-semibold transition-colors disabled:opacity-60 ${
        current ? 'border-pink-500 bg-pink-500 text-white' : 'border-pink-200 bg-white text-ink active:bg-pink-100'
      }`}
    >
      {children}
    </button>
  );
}
