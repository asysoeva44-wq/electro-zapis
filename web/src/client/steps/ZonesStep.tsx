import { ZONES, type ZoneId } from '../../../../shared/zones';
import { Chip } from '../../ui/Chip';

interface Props {
  selected: ZoneId[];
  doesMale: boolean;
  fourHands: boolean;
  /** Validation message (from validateZones), shown under the chips. */
  hint: string | null;
  onToggle: (zone: ZoneId) => void;
  onFourHands: (value: boolean) => void;
}

export function ZonesStep({ selected, doesMale, fourHands, hint, onToggle, onFourHands }: Props) {
  const zones = ZONES.filter((z) => z.id !== 'male' || doesMale);
  return (
    <div className="flex flex-col gap-6">
      <div>
        <div className="flex flex-wrap gap-2">
          {zones.map((z) => (
            <Chip key={z.id} selected={selected.includes(z.id)} onChange={() => onToggle(z.id)}>
              {z.label}
            </Chip>
          ))}
        </div>
        {hint && <p className="mt-3 text-sm text-muted">{hint}</p>}
      </div>

      <label className="flex min-h-[64px] cursor-pointer items-center gap-4 rounded-3xl border border-pink-100 bg-white px-4 py-3">
        <span className="flex flex-1 flex-col">
          <span className="text-base font-semibold">В 4 руки</span>
          <span className="text-sm text-muted">Второго мастера подберём сами</span>
        </span>
        <input
          type="checkbox"
          role="switch"
          checked={fourHands}
          onChange={(e) => onFourHands(e.target.checked)}
          className="peer sr-only"
        />
        <span
          aria-hidden
          className="relative h-7 w-12 shrink-0 rounded-full bg-pink-200 transition-colors after:absolute after:left-0.5 after:top-0.5 after:h-6 after:w-6 after:rounded-full after:bg-white after:shadow after:transition-transform after:content-[''] peer-checked:bg-pink-500 peer-checked:after:translate-x-5 peer-focus-visible:ring-2 peer-focus-visible:ring-pink-300"
        />
      </label>
    </div>
  );
}
