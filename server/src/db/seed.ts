import { checkSlot, masterBusyMinutes, tableLoad, type DayContext } from '../../../shared/availability';
import { addDays, formatDate, formatTime, mondayOf } from '../../../shared/time';
import type { Booking, Master, Shift } from '../../../shared/types';
import type { ZoneId } from '../../../shared/zones';
import type { Repo } from './repo';

const H = 60;

function days(list: number[], from: number, to: number): Record<number, [number, number]> {
  return Object.fromEntries(list.map((d) => [d, [from * H, to * H] as [number, number]]));
}

// Weekday index: 0 = Monday ... 6 = Sunday. Wednesday is the only overstaffed day (5 masters 12:00-15:00).
const PATTERNS: { name: string; doesMale: boolean; days: Record<number, [number, number]> }[] = [
  { name: 'Мастер 1', doesMale: false, days: days([0, 1, 2, 3, 4], 9, 21) },
  { name: 'Мастер 2', doesMale: true, days: days([1, 2, 3, 4, 5], 9, 21) },
  { name: 'Мастер 3', doesMale: false, days: days([2, 3, 4, 5, 6], 9, 21) },
  { name: 'Мастер 4', doesMale: true, days: days([0, 3, 4, 5, 6], 9, 21) },
  { name: 'Мастер 5', doesMale: false, days: days([5, 6, 0, 1, 2], 9, 15) },
  { name: 'Патимат', doesMale: false, days: { ...days([0, 1, 2], 12, 18), ...days([5, 6], 15, 21) } },
];

function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const FEMALE = ['Анна', 'Мария', 'Елена', 'Ольга', 'Наталья', 'Екатерина', 'Татьяна', 'Ирина', 'Юлия', 'Алина', 'Дарья', 'Виктория', 'Полина', 'Светлана', 'Ксения', 'Диана', 'Алёна', 'Кристина', 'Вероника', 'Софья'];
const FEMALE_SUR = ['Иванова', 'Петрова', 'Смирнова', 'Кузнецова', 'Попова', 'Соколова', 'Лебедева', 'Козлова', 'Новикова', 'Морозова', 'Волкова', 'Соловьёва'];
const MALE = ['Алексей Орлов', 'Дмитрий Фёдоров', 'Сергей Беляев'];

const ZONE_SETS: Record<number, ZoneId[][]> = {
  30: [['face'], ['armpits'], ['hairline']],
  60: [['armpits', 'bikini'], ['face', 'armpits'], ['legs_lower'], ['arms', 'armpits']],
  90: [['legs_lower', 'armpits'], ['bikini', 'legs_upper'], ['arms', 'legs_lower']],
  120: [['legs_upper', 'legs_lower'], ['legs_lower', 'bikini', 'armpits'], ['arms', 'legs_lower', 'armpits']],
};
const MALE_ZONES: ZoneId[][] = [['male'], ['male', 'face']];

function pick<T>(rnd: () => number, xs: T[]): T {
  return xs[Math.floor(rnd() * xs.length)];
}

/**
 * Fills an empty database with demo data tied to `today`. Everything is planned in memory and
 * written in one transaction with multi-row INSERTs, so a remote database costs ~15 round trips.
 */
export function seedDemo(repo: Repo, today: string): Promise<void> {
  return repo.tx((t) => seedInTx(t, today));
}

async function seedInTx(repo: Repo, today: string): Promise<void> {
  const rnd = mulberry32(20261201);
  await repo.updateSettings({ tables: 4, devices: 4, openMin: 9 * H, closeMin: 21 * H, adminPin: '1234' });

  const masters: Master[] = [];
  for (const [i, p] of PATTERNS.entries())
    masters.push(await repo.insertMaster({ name: p.name, doesMale: p.doesMale, active: true, sortOrder: i + 1 }));
  const settings = await repo.getSettings();

  // shifts: current week + 2 more, same weekly pattern
  const monday = mondayOf(today);
  const allShifts: Shift[] = [];
  for (let w = 0; w < 3; w++)
    for (let d = 0; d < 7; d++) {
      const date = addDays(monday, w * 7 + d);
      PATTERNS.forEach((p, i) => {
        const t = p.days[d];
        if (t) allShifts.push({ masterId: masters[i].id, date, startMin: t[0], endMin: t[1] });
      });
    }
  await repo.insertShifts(allShifts);

  const byDate = new Map<string, Booking[]>();
  const ctxOf = (date: string): DayContext => ({
    date,
    masters,
    shifts: allShifts.filter((s) => s.date === date),
    bookings: byDate.get(date) ?? [],
    settings,
  });
  const usedPhones = new Set<string>();
  const newPhone = (): string => {
    for (;;) {
      const p = `+7900${String(Math.floor(rnd() * 10_000_000)).padStart(7, '0')}`;
      if (!usedPhones.has(p)) {
        usedPhones.add(p);
        return p;
      }
    }
  };
  // planned bookings get temporary ids (their index + 1) until they are inserted at the end
  const planned: Booking[] = [];
  const place = (
    date: string,
    masterId: number,
    startMin: number,
    durationMin: number,
    zones: ZoneId[],
    opts: { fourHands?: boolean; male?: boolean; status?: Booking['status'] } = {},
  ): boolean => {
    const r = checkSlot(ctxOf(date), { masterId, startMin, durationMin, fourHands: opts.fourHands ?? false });
    if (!r.ok) return false;
    const b: Booking = {
      id: planned.length + 1,
      createdAt: '',
      masterId,
      secondMasterId: r.secondMasterId,
      date,
      startMin,
      durationMin,
      zones,
      clientName: opts.male ? pick(rnd, MALE) : `${pick(rnd, FEMALE)} ${pick(rnd, FEMALE_SUR)}`,
      clientPhone: newPhone(),
      telegramId: null,
      source: rnd() < 0.65 ? 'client' : 'admin',
      status: opts.status ?? 'active',
      forced: false,
      adminComment: null,
    };
    byDate.set(date, [...(byDate.get(date) ?? []), b]);
    planned.push(b);
    return true;
  };
  const earliest = (date: string) => (date === today ? 12 * H : settings.openMin);

  // one booking cancelled by the salon (placed first: cancelled bookings never occupy anything)
  place(addDays(today, 5), masters[0].id, 15 * H, 60, ['armpits', 'bikini'], { status: 'cancelled_salon' });

  // two four-hands bookings
  for (const offset of [2, 9]) {
    const date = addDays(today, offset);
    let done = false;
    for (let start = 12 * H; start <= 15 * H && !done; start += 30)
      for (const m of masters)
        if (place(date, m.id, start, 120, ['legs_upper', 'legs_lower', 'arms'], { fourHands: true })) {
          done = true;
          break;
        }
  }
  // one full-body booking
  for (let start = 10 * H; start <= 14 * H; start += 30)
    if (place(addDays(today, 4), masters[0].id, start, 180, ['full_body'])) break;

  // random fill to a target table load per day
  for (let offset = 0; offset < 14; offset++) {
    const date = addDays(today, offset);
    const target = 40 + Math.floor(rnd() * 21);
    for (let attempt = 0; attempt < 400 && tableLoad(ctxOf(date)) < target; attempt++) {
      const working = masters.filter((m) => ctxOf(date).shifts.some((s) => s.masterId === m.id));
      // keep each master under ~45% of their shift so free slots remain for clients
      const open = working.filter((w) => {
        const sh = ctxOf(date).shifts.find((x) => x.masterId === w.id)!;
        return masterBusyMinutes(ctxOf(date), w.id) <= 0.45 * (sh.endMin - sh.startMin);
      });
      if (open.length === 0) break;
      const m = pick(rnd, open);
      const male = m.doesMale && rnd() < 0.18;
      const dur = male ? pick(rnd, [60, 90, 120]) : pick(rnd, [30, 60, 60, 90, 90, 90, 120, 120]);
      const zones = male ? pick(rnd, MALE_ZONES) : pick(rnd, ZONE_SETS[dur]);
      const slots = Math.floor((settings.closeMin - dur - earliest(date)) / 30) + 1;
      const start = earliest(date) + Math.floor(rnd() * slots) * 30;
      place(date, m.id, start, dur, zones, { male });
    }
  }

  const saved = await repo.insertBookings(planned.map(({ id: _id, createdAt: _createdAt, ...b }) => b));
  const created = saved.map((b) => ({ b, master: masters.find((m) => m.id === b.masterId)! }));

  // salon notifications about a few client bookings
  const recent = created.filter((c) => c.b.status === 'active' && c.b.source === 'client').slice(0, 4);
  for (const { b, master } of recent.reverse())
    await repo.addNotification({
      recipient: 'salon',
      bookingId: b.id,
      kind: 'salon_new_booking',
      text: `🆕 Новая запись: ${b.clientName.split(' ')[0]}, ${formatDate(b.date)} ${formatTime(b.startMin)}, ${master.name}`,
    });
}

export async function ensureSeeded(repo: Repo, today: string): Promise<void> {
  if ((await repo.listMasters()).length === 0) await seedDemo(repo, today);
}
