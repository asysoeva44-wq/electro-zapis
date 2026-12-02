export type ZoneId =
  | 'face' | 'hairline' | 'armpits' | 'bikini' | 'legs_upper'
  | 'legs_lower' | 'arms' | 'toes' | 'full_body' | 'male';

export const ZONES: { id: ZoneId; label: string }[] = [
  { id: 'face', label: 'Лицо (усики, подбородок)' },
  { id: 'hairline', label: 'Линия роста волос' },
  { id: 'armpits', label: 'Подмышки' },
  { id: 'bikini', label: 'Глубокое бикини' },
  { id: 'legs_upper', label: 'Ноги выше колена' },
  { id: 'legs_lower', label: 'Ноги ниже колена' },
  { id: 'arms', label: 'Руки' },
  { id: 'toes', label: 'Пальцы ног' },
  { id: 'full_body', label: 'Всё тело' },
  { id: 'male', label: 'Мужская эпиляция' },
];

export const DURATIONS = [30, 60, 90, 120, 150, 180, 210, 240];
export const DEFAULT_DURATION = 60;
export const FULL_BODY_MIN = 180;
export const STEP = 30;

export function durationOptions(zones: ZoneId[]): number[] {
  return zones.includes('full_body') ? DURATIONS.filter((d) => d >= FULL_BODY_MIN) : [...DURATIONS];
}

export function validateZones(zones: ZoneId[], masterDoesMale: boolean): string | null {
  if (zones.length === 0) return 'Выберите хотя бы одну зону';
  if (zones.includes('male') && !masterDoesMale) return 'Этот мастер не делает мужскую эпиляцию';
  return null;
}
