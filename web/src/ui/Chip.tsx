import type { ReactNode } from 'react';

interface Props {
  selected: boolean;
  onChange: (selected: boolean) => void;
  disabled?: boolean;
  children: ReactNode;
}

/** Toggle chip: tap flips the selection. */
export function Chip({ selected, onChange, disabled, children }: Props) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      disabled={disabled}
      onClick={() => onChange(!selected)}
      className={`min-h-[44px] rounded-full border px-4 text-sm font-medium transition-colors disabled:opacity-40 ${
        selected ? 'border-pink-500 bg-pink-500 text-white' : 'border-pink-200 bg-white text-ink active:bg-pink-100'
      }`}
    >
      {children}
    </button>
  );
}
