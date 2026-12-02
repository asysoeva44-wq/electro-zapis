import { formatDate, formatDuration, formatTime } from '../../../../shared/time';
import { ZONES, type ZoneId } from '../../../../shared/zones';
import { Button } from '../../ui/Button';

export function zoneLabels(zones: ZoneId[]): string {
  return zones.map((id) => ZONES.find((z) => z.id === id)?.label ?? id).join(', ');
}

export interface SummaryData {
  date: string;
  startMin: number;
  durationMin: number;
  zones: ZoneId[];
  masterName: string;
  fourHands: boolean;
  /** Name of the second master once the salon has picked one. */
  secondMasterName?: string;
}

/** Card with the booking details; used before submitting and on the Done screen. */
export function BookingSummary({ data }: { data: SummaryData }) {
  const rows: [string, string][] = [
    ['Дата', formatDate(data.date)],
    ['Время', `${formatTime(data.startMin)} – ${formatTime(data.startMin + data.durationMin)}`],
    ['Мастер', data.masterName],
    ['Зоны', zoneLabels(data.zones)],
    ['Длительность', formatDuration(data.durationMin)],
  ];
  if (data.fourHands) rows.push(['В 4 руки', data.secondMasterName ? `второй мастер — ${data.secondMasterName}` : 'да']);
  return (
    <dl className="divide-y divide-pink-100 rounded-3xl border border-pink-100 bg-white px-4 shadow-soft">
      {rows.map(([k, v]) => (
        <div key={k} className="flex gap-4 py-3">
          <dt className="w-28 shrink-0 text-sm text-muted">{k}</dt>
          <dd className="min-w-0 flex-1 text-sm font-medium">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

interface Props {
  summary: SummaryData;
  /** The booking was made with a Telegram id, so the bot has sent the confirmation. */
  confirmationSent: boolean;
  onMyBookings: () => void;
  onHome: () => void;
}

export function Done({ summary, confirmationSent, onMyBookings, onHome }: Props) {
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col items-center gap-3 pt-4 text-center">
        <span
          aria-hidden
          className="flex h-16 w-16 items-center justify-center rounded-full bg-pink-100 text-3xl text-pink-700"
        >
          ✓
        </span>
        <h1 className="text-2xl font-semibold">Вы записаны</h1>
        <p className="text-sm text-muted">Ждём вас по адресу Земляной вал, 36с2</p>
        {confirmationSent && <p className="text-sm text-pink-700">Подтверждение пришло в чат с ботом</p>}
      </div>
      <BookingSummary data={summary} />
      <div className="flex flex-col gap-3">
        <Button full onClick={onMyBookings}>
          Мои записи
        </Button>
        <Button full variant="secondary" onClick={onHome}>
          На главную
        </Button>
      </div>
    </div>
  );
}
