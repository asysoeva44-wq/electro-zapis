import { formatPhoneInput } from './phone';

export const inputClass =
  'min-h-[48px] w-full rounded-2xl border border-pink-200 bg-white px-4 text-base text-ink placeholder:text-muted/60 focus:border-pink-500 focus:outline-none focus:ring-2 focus:ring-pink-100';

interface Props {
  value: string;
  onChange: (value: string) => void;
  id?: string;
}

/** Phone field that formats itself as `+7 (___) ___-__-__` while typing. */
export function PhoneInput({ value, onChange, id }: Props) {
  return (
    <input
      id={id}
      type="tel"
      inputMode="tel"
      autoComplete="tel"
      placeholder="+7 (___) ___-__-__"
      value={value}
      onChange={(e) => onChange(formatPhoneInput(e.target.value))}
      className={inputClass}
    />
  );
}
