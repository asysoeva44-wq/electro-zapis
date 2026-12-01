import { formatTime } from '../../../../shared/time';
import { DayStrip } from '../../ui/DayStrip';

export interface DayOption {
  date: string;
  working: boolean;
}

interface Props {
  /** null while loading */
  days: DayOption[] | null;
  date?: string;
  /** Free start minutes for `date`; null while loading */
  slots: number[] | null;
  startMin?: number;
  onDate: (date: string) => void;
  onSlot: (startMin: number) => void;
}

export function SlotStep({ days, date, slots, startMin, onDate, onSlot }: Props) {
  if (days === null) return <p className="py-8 text-center text-muted">Загружаем расписание…</p>;
  if (!days.some((d) => d.working))
    return <p className="py-8 text-center text-muted">У мастера нет рабочих дней в ближайшие две недели</p>;

  const working = new Set(days.filter((d) => d.working).map((d) => d.date));
  return (
    <div className="flex flex-col gap-5">
      <DayStrip days={days.map((d) => d.date)} value={date ?? null} onChange={onDate} disabled={(d) => !working.has(d)} />
      {!date ? (
        <p className="py-6 text-center text-muted">Выберите день</p>
      ) : slots === null ? (
        <p className="py-6 text-center text-muted">Ищем свободное время…</p>
      ) : slots.length === 0 ? (
        <p className="rounded-2xl bg-pink-50 px-4 py-6 text-center text-muted">На этот день свободных окон нет</p>
      ) : (
        <div className="grid grid-cols-4 gap-2">
          {slots.map((s) => {
            const selected = s === startMin;
            return (
              <button
                key={s}
                type="button"
                aria-pressed={selected}
                onClick={() => onSlot(s)}
                className={`min-h-[48px] rounded-2xl border text-base font-medium tabular-nums transition-colors ${
                  selected ? 'border-pink-500 bg-pink-500 text-white' : 'border-pink-200 bg-white text-ink active:bg-pink-50'
                }`}
              >
                {formatTime(s)}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
