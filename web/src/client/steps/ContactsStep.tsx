import { normalizePhone } from '../../../../shared/time';
import { inputClass, PhoneInput } from '../PhoneInput';

export function contactsValid(name: string, phone: string, consent: boolean): boolean {
  return name.trim() !== '' && normalizePhone(phone) !== null && consent;
}

interface Props {
  name: string;
  phone: string;
  consent: boolean;
  onName: (name: string) => void;
  onPhone: (phone: string) => void;
  onConsent: (consent: boolean) => void;
  /** Admin enters a client's contacts: no consent checkbox. Default true. */
  showConsent?: boolean;
  namePlaceholder?: string;
}

export function ContactsStep({
  name,
  phone,
  consent,
  onName,
  onPhone,
  onConsent,
  showConsent = true,
  namePlaceholder = 'Как к вам обращаться',
}: Props) {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <label htmlFor="client-name" className="text-sm font-medium text-muted">
          Имя
        </label>
        <input
          id="client-name"
          type="text"
          autoComplete="given-name"
          placeholder={namePlaceholder}
          value={name}
          onChange={(e) => onName(e.target.value)}
          className={inputClass}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="client-phone" className="text-sm font-medium text-muted">
          Телефон
        </label>
        <PhoneInput id="client-phone" value={phone} onChange={onPhone} />
      </div>
      {showConsent && (
        <label className="flex min-h-[44px] cursor-pointer items-center gap-3 text-sm">
          <input
            type="checkbox"
            checked={consent}
            onChange={(e) => onConsent(e.target.checked)}
            className="h-5 w-5 shrink-0 accent-pink-500"
          />
          <span>Согласна на обработку персональных данных</span>
        </label>
      )}
    </div>
  );
}
