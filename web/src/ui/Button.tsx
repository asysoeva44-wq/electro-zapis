import type { ButtonHTMLAttributes } from 'react';

type Variant = 'primary' | 'secondary' | 'danger';

const STYLES: Record<Variant, string> = {
  primary: 'bg-pink-500 text-white active:bg-pink-700 shadow-soft',
  secondary: 'bg-pink-100 text-pink-700 active:bg-pink-200',
  danger: 'bg-white text-danger border border-danger/40 active:bg-danger/10',
};

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  full?: boolean;
}

export function Button({ variant = 'primary', full = false, className = '', type = 'button', ...rest }: Props) {
  return (
    <button
      type={type}
      className={`inline-flex min-h-[48px] items-center justify-center rounded-2xl px-5 text-base font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
        full ? 'w-full' : ''
      } ${STYLES[variant]} ${className}`}
      {...rest}
    />
  );
}
