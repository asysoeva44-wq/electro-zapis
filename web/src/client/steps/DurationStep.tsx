import { formatDuration } from '../../../../shared/time';

interface Props {
  options: number[];
  value: number;
  fullBody: boolean;
  onChange: (durationMin: number) => void;
}

export function DurationStep({ options, value, fullBody, onChange }: Props) {
  return (
    <div className="flex flex-col gap-4">
      {fullBody && (
        <div className="rounded-2xl bg-pink-50 px-4 py-3 text-sm text-pink-700">Всё тело — минимум 3 часа</div>
      )}
      <div className="grid grid-cols-2 gap-3">
        {options.map((d) => {
          const selected = d === value;
          return (
            <button
              key={d}
              type="button"
              aria-pressed={selected}
              onClick={() => onChange(d)}
              className={`min-h-[56px] rounded-2xl border text-base font-semibold transition-colors ${
                selected ? 'border-pink-500 bg-pink-500 text-white' : 'border-pink-200 bg-white text-ink active:bg-pink-50'
              }`}
            >
              {formatDuration(d)}
            </button>
          );
        })}
      </div>
    </div>
  );
}
