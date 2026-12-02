import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { addDays, formatTime, nowMoscow } from '../../../shared/time';
import type { Booking } from '../../../shared/types';
import type { ZoneId } from '../../../shared/zones';
import { api, type AdminDay } from '../api';
import { DayStrip } from '../ui/DayStrip';
import { pluralRu, useAdmin } from './adminContext';
import { BookingSheet } from './BookingSheet';
import { ALERT_TEXT, diaryLayout, PX_PER_MIN, warningLine, type DiaryBlock, type DiaryColumn } from './diaryLayout';

/** The strip shows this many days before and after today. */
export const DAYS_AROUND = 30;
const AXIS_W = 44;
const HEADER_H = 40;

const ZONE_SHORT: Record<ZoneId, string> = {
  face: 'лицо',
  hairline: 'линия роста',
  armpits: 'подмышки',
  bikini: 'бикини',
  legs_upper: 'ноги выше кол.',
  legs_lower: 'ноги ниже кол.',
  arms: 'руки',
  toes: 'пальцы ног',
  full_body: 'всё тело',
  male: 'мужская',
};
export const zonesShort = (zones: ZoneId[]) => zones.map((z) => ZONE_SHORT[z] ?? z).join(', ');

export function Diary() {
  const { settings, diaryDate: date, setDiaryDate: setDate, setUnread, onError } = useAdmin();
  const navigate = useNavigate();
  const today = nowMoscow().date;
  const days = useMemo(
    () => Array.from({ length: DAYS_AROUND * 2 + 1 }, (_, i) => addDays(today, i - DAYS_AROUND)),
    [today],
  );

  const [day, setDay] = useState<AdminDay | null>(null);
  const [reload, setReload] = useState(0);
  const [only, setOnly] = useState<number | 'all'>('all');
  const [openId, setOpenId] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    api.admin
      .day(date)
      .then((d) => {
        if (cancelled) return;
        setDay(d);
        setUnread(d.unread);
      })
      .catch((e) => !cancelled && onError(e));
    return () => {
      cancelled = true;
    };
  }, [date, reload, setUnread, onError]);

  const refresh = useCallback(() => setReload((n) => n + 1), []);
  const shown = day?.date === date ? day : null;

  // keep the selected day visible in the strip (it starts 30 days back)
  const stripRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = stripRef.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
    el?.scrollIntoView?.({ block: 'nearest', inline: 'center' });
  }, [date]);

  const openBooking = shown?.bookings.find((b) => b.id === openId) ?? null;
  const openAlert = openBooking && shown ? alertOf(openBooking, shown) : null;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <div ref={stripRef}>
        <DayStrip days={days} value={date} onChange={setDate} />
      </div>

      {!shown ? (
        <p className="py-10 text-center text-muted">Загружаем день…</p>
      ) : (
        <DayView
          day={shown}
          openMin={settings.openMin}
          closeMin={settings.closeMin}
          only={only}
          onOnly={setOnly}
          onOpen={setOpenId}
          onReplacements={() => navigate('/admin/replacements')}
        />
      )}

      <button
        type="button"
        aria-label="Новая запись"
        onClick={() => navigate('/admin/new')}
        className="fixed right-4 z-20 flex h-14 w-14 items-center justify-center rounded-full bg-pink-500 text-white shadow-soft active:bg-pink-700"
        style={{ bottom: 'calc(env(safe-area-inset-bottom) + 72px)' }}
      >
        <svg width="26" height="26" viewBox="0 0 24 24" fill="none" aria-hidden>
          <path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
        </svg>
      </button>

      {shown && (
        <BookingSheet
          booking={openBooking}
          alert={openAlert}
          masters={shown.masters}
          onClose={() => setOpenId(null)}
          onChanged={refresh}
        />
      )}
    </div>
  );
}

function alertOf(b: Booking, day: AdminDay): DiaryBlock['alert'] {
  return day.replacementIds.includes(b.id) ? 'replacement' : b.forced ? 'forced' : null;
}

interface DayViewProps {
  day: AdminDay;
  openMin: number;
  closeMin: number;
  only: number | 'all';
  onOnly: (v: number | 'all') => void;
  onOpen: (bookingId: number) => void;
  onReplacements: () => void;
}

function DayView({ day, openMin, closeMin, only, onOnly, onOpen, onReplacements }: DayViewProps) {
  // widen the visible range when shifts or (forced) bookings fall outside salon hours
  const { from, to } = useMemo(() => {
    const active = day.bookings.filter((b) => b.status === 'active');
    const starts = [openMin, ...day.shifts.map((s) => s.startMin), ...active.map((b) => b.startMin)];
    const ends = [closeMin, ...day.shifts.map((s) => s.endMin), ...active.map((b) => b.startMin + b.durationMin)];
    return { from: Math.floor(Math.min(...starts) / 60) * 60, to: Math.ceil(Math.max(...ends) / 60) * 60 };
  }, [day, openMin, closeMin]);

  const { columns } = useMemo(() => diaryLayout(day, from, to), [day, from, to]);
  const visible = only === 'all' ? columns : columns.filter((c) => c.master.id === only);
  // global count, same as the Replacements screen; the red blocks below stay per day
  const replacements = day.replacementCount;
  const height = (to - from) * PX_PER_MIN;
  const hours: number[] = [];
  for (let m = from; m <= to; m += 60) hours.push(m);

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <span
          className={`rounded-full px-3 py-1.5 text-sm font-medium ${
            day.load > 100 ? 'bg-danger/10 text-danger' : 'bg-pink-100 text-pink-700'
          }`}
        >
          Загрузка столов: {day.load}%
        </span>
        <select
          aria-label="Какие мастера"
          value={only}
          onChange={(e) => onOnly(e.target.value === 'all' ? 'all' : Number(e.target.value))}
          className="ml-auto min-h-[44px] max-w-[50%] rounded-2xl border border-pink-200 bg-white px-3 text-base"
        >
          <option value="all">Все мастера</option>
          {columns.map((c) => (
            <option key={c.master.id} value={c.master.id}>
              {c.master.name}
            </option>
          ))}
        </select>
      </div>

      {replacements > 0 && (
        <button
          type="button"
          onClick={onReplacements}
          className="flex min-h-[44px] items-center justify-between gap-2 rounded-2xl bg-danger px-4 text-left text-sm font-semibold text-white active:opacity-90"
        >
          <span>
            {replacements} {pluralRu(replacements, 'запись требует', 'записи требуют', 'записей требуют')} замены
          </span>
          <span aria-hidden>›</span>
        </button>
      )}
      {day.warnings.length > 0 && (
        <p className="rounded-2xl bg-pink-50 px-3 py-1.5 text-sm leading-snug text-pink-700">⚠ {warningLine(day.warnings)}</p>
      )}

      {columns.length === 0 ? (
        <p className="rounded-2xl bg-pink-50 px-4 py-8 text-center text-muted">В этот день никто не работает и записей нет</p>
      ) : (
        <div
          data-testid="diary-grid"
          className="relative min-h-[320px] flex-1 overflow-auto overscroll-contain rounded-2xl border border-pink-100 bg-white"
        >
          <div className="flex w-max min-w-full">
            {/* time axis: sticky to the left while columns scroll sideways */}
            <div className="sticky left-0 z-20 shrink-0 bg-white" style={{ width: AXIS_W }}>
              <div className="sticky top-0 z-30 border-b border-pink-100 bg-white" style={{ height: HEADER_H }} />
              <div className="relative border-r border-pink-100" style={{ height }}>
                {hours
                  .filter((m) => m < to)
                  .map((m) => (
                    <span
                      key={m}
                      className="absolute right-1.5 text-[11px] tabular-nums leading-none text-muted"
                      style={{ top: m === from ? 3 : (m - from) * PX_PER_MIN - 5 }}
                    >
                      {formatTime(m)}
                    </span>
                  ))}
              </div>
            </div>
            {visible.map((c) => (
              <Column
                key={c.master.id}
                column={c}
                from={from}
                height={height}
                hours={hours}
                wide={visible.length === 1}
                onOpen={onOpen}
              />
            ))}
          </div>
        </div>
      )}
    </>
  );
}

interface ColumnProps {
  column: DiaryColumn;
  from: number;
  height: number;
  hours: number[];
  wide: boolean;
  onOpen: (bookingId: number) => void;
}

/** Width so that two columns fill the grid next to the time axis at phone width. */
const COLUMN_W = `max(150px, calc((min(100vw, 32rem) - 2rem - 2px - ${AXIS_W}px) / 2))`;

function Column({ column, from, height, hours, wide, onOpen }: ColumnProps) {
  const { master, shift, blocks, free } = column;
  const y = (m: number) => (m - from) * PX_PER_MIN;
  const lanes = useMemo(() => assignLanes(blocks), [blocks]);
  return (
    <div className={`shrink-0 border-r border-pink-100 last:border-r-0 ${wide ? 'flex-1' : ''}`} style={wide ? undefined : { width: COLUMN_W }}>
      <div
        className="sticky top-0 z-10 flex flex-col justify-center border-b border-pink-100 bg-white px-2"
        style={{ height: HEADER_H }}
      >
        <span className="truncate text-sm font-semibold leading-tight">{master.name}</span>
        <span className="truncate text-[11px] leading-tight text-muted">
          {shift ? `${formatTime(shift.startMin)}–${formatTime(shift.endMin)}` : 'не на смене'}
        </span>
      </div>
      <div className="relative bg-pink-50/60" style={{ height }}>
        {shift && (
          <div
            className="absolute inset-x-0 bg-white"
            style={{ top: y(shift.startMin), height: (shift.endMin - shift.startMin) * PX_PER_MIN }}
          />
        )}
        {hours.map((m) => (
          <div key={m} className="absolute inset-x-0 border-t border-pink-100" style={{ top: y(m) }} />
        ))}
        {free.map((f) =>
          (f.endMin - f.startMin) * PX_PER_MIN >= 30 ? (
            <div
              key={f.startMin}
              className="absolute inset-x-1 flex items-center justify-center rounded-lg border border-dashed border-ok/40 text-[11px] text-ok"
              style={{ top: y(f.startMin) + 2, height: (f.endMin - f.startMin) * PX_PER_MIN - 4 }}
            >
              свободно
            </div>
          ) : null,
        )}
        {blocks.map((b, i) => (
          <BlockView key={`${b.booking.id}-${b.role}`} block={b} lane={lanes[i].lane} lanes={lanes[i].count} onOpen={onOpen} />
        ))}
      </div>
    </div>
  );
}

/**
 * Overlapping blocks only happen with forced double-bookings; each group of overlapping blocks
 * is split side by side (lane i of `count`) so none hides another. Blocks come sorted by start.
 */
function assignLanes(blocks: DiaryBlock[]): { lane: number; count: number }[] {
  const out: { lane: number; count: number }[] = [];
  let group: { lane: number; count: number }[] = [];
  let laneEnds: number[] = [];
  let groupEnd = -1;
  for (const { booking: b } of blocks) {
    if (b.startMin >= groupEnd) {
      group.forEach((g) => (g.count = Math.max(1, laneEnds.length)));
      group = [];
      laneEnds = [];
      groupEnd = -1;
    }
    let lane = laneEnds.findIndex((end) => end <= b.startMin);
    if (lane === -1) lane = laneEnds.length;
    laneEnds[lane] = b.startMin + b.durationMin;
    groupEnd = Math.max(groupEnd, b.startMin + b.durationMin);
    const item = { lane, count: 1 };
    group.push(item);
    out.push(item);
  }
  group.forEach((g) => (g.count = Math.max(1, laneEnds.length)));
  return out;
}

interface BlockProps {
  block: DiaryBlock;
  lane: number;
  lanes: number;
  onOpen: (id: number) => void;
}

function BlockView({ block, lane, lanes, onOpen }: BlockProps) {
  const { booking: b, top, height, role, alert } = block;
  const fourHands = b.secondMasterId !== null;
  const h = Math.max(height, 36) - 3;
  return (
    <button
      type="button"
      onClick={() => onOpen(b.id)}
      className={`absolute z-[1] flex flex-col items-start overflow-hidden rounded-lg px-1.5 py-1 text-left leading-tight shadow-sm active:brightness-95 ${
        alert ? 'border-2 border-danger' : 'border border-pink-300'
      } ${role === 'second' ? 'bg-pink-50' : 'bg-pink-100'}`}
      style={{
        top: top + 1.5,
        height: h,
        left: `calc(${(lane / lanes) * 100}% + 4px)`,
        width: `calc(${100 / lanes}% - 8px)`,
      }}
    >
      <span className="flex w-full items-center gap-1 text-[11px] font-semibold tabular-nums text-pink-700">
        <span className="truncate">
          {formatTime(b.startMin)}–{formatTime(b.startMin + b.durationMin)}
        </span>
        {fourHands && (
          <span className="ml-auto shrink-0 rounded bg-white/80 px-1 text-[10px] font-semibold text-pink-700">4 руки</span>
        )}
      </span>
      <span className="w-full truncate text-[13px] font-semibold text-ink">{b.clientName}</span>
      {alert && <span className="w-full truncate text-[11px] font-medium text-danger">{ALERT_TEXT[alert]}</span>}
      <span className="w-full truncate text-[11px] text-muted">{zonesShort(b.zones)}</span>
    </button>
  );
}
