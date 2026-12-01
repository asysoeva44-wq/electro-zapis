import { formatDate } from '../../../shared/time';

interface Props {
  days: string[];
  value: string | null;
  onChange: (date: string) => void;
  disabled?: (date: string) => boolean;
}

/** Horizontally scrolling row of day buttons; scrolls inside itself, never the page. */
export function DayStrip({ days, value, onChange, disabled }: Props) {
  return (
    <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 py-1">
      {days.map((d) => {
        const off = disabled?.(d) ?? false;
        const [wd, rest] = formatDate(d).split(', ');
        const selected = d === value;
        return (
          <button
            key={d}
            type="button"
            disabled={off}
            aria-pressed={selected}
            onClick={() => onChange(d)}
            className={`flex min-h-[64px] min-w-[64px] shrink-0 flex-col items-center justify-center rounded-2xl border px-2 text-sm transition-colors disabled:opacity-35 ${
              selected ? 'border-pink-500 bg-pink-500 text-white' : 'border-pink-200 bg-white text-ink'
            }`}
          >
            <span className="text-xs opacity-80">{wd}</span>
            <span className="font-semibold">{rest ?? ''}</span>
          </button>
        );
      })}
    </div>
  );
}
