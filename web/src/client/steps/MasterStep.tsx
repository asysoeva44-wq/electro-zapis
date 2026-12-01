import type { Master } from '../../../../shared/types';

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
}

interface Props {
  masters: Master[];
  value?: number;
  onSelect: (master: Master) => void;
}

export function MasterStep({ masters, value, onSelect }: Props) {
  return (
    <ul className="flex flex-col gap-3">
      {masters.map((m) => {
        const selected = m.id === value;
        return (
          <li key={m.id}>
            <button
              type="button"
              aria-pressed={selected}
              onClick={() => onSelect(m)}
              className={`flex min-h-[72px] w-full items-center gap-4 rounded-3xl border bg-white px-4 py-3 text-left transition-colors ${
                selected ? 'border-pink-500 ring-2 ring-pink-200' : 'border-pink-100 active:bg-pink-50'
              }`}
            >
              <span
                aria-hidden
                className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-pink-100 font-serif text-lg text-pink-700"
              >
                {initials(m.name)}
              </span>
              <span className="flex min-w-0 flex-1 flex-col items-start gap-1">
                <span className="max-w-full truncate text-base font-semibold">{m.name}</span>
                {m.doesMale && (
                  <span className="rounded-full bg-pink-50 px-2 py-0.5 text-xs text-pink-700">♂ мужская эпиляция</span>
                )}
              </span>
              <span
                aria-hidden
                className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-xs ${
                  selected ? 'border-pink-500 bg-pink-500 text-white' : 'border-pink-200'
                }`}
              >
                {selected ? '✓' : ''}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
