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
  180: [['full_body'], ['legs_upper', 'legs_lower', 'bikini', 'armpits'], ['legs_upper', 'legs_lower', 'arms']],
};
const MALE_ZONES: ZoneId[][] = [['male'], ['male', 'face']];
/** Weighted duration mix of the random fill. */
const DURATIONS = [30, 30, 60, 60, 60, 90, 90, 90, 120, 120, 180];
/** Demo-load shape: share of each shift a master may be booked for, and the day table load range. */
const MASTER_CAP = 0.6;
const LOAD_MIN = 30;
const LOAD_SPAN = 14;
/** Duration a viewer must always be able to book (alone, and in four hands on most days). */
const LONG = 120;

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

  const shiftsByDate = new Map<string, Shift[]>();
  for (const s of allShifts) shiftsByDate.set(s.date, [...(shiftsByDate.get(s.date) ?? []), s]);
  const byDate = new Map<string, Booking[]>();
  const ctxOf = (date: string): DayContext => ({
    date,
    masters,
    shifts: shiftsByDate.get(date) ?? [],
    bookings: byDate.get(date) ?? [],
    settings,
  });
  /** Is there any start for this request on the day? (freeSlots with an early exit) */
  const hasSlot = (ctx: DayContext, masterId: number, durationMin: number, fourHands: boolean): boolean => {
    for (let start = settings.openMin; start + durationMin <= settings.closeMin; start += 30)
      if (checkSlot(ctx, { masterId, startMin: start, durationMin, fourHands }).ok) return true;
    return false;
  };
  /**
   * The demo promise: every working master keeps a free LONG window, and the masters in
   * `fourHandsOk` keep a LONG four-hands window (a free second master and two devices).
   */
  const bookable = (date: string, fourHandsOk: Set<number>): boolean => {
    const ctx = ctxOf(date);
    return ctx.shifts.every(
      (s) => hasSlot(ctx, s.masterId, LONG, false) && (!fourHandsOk.has(s.masterId) || hasSlot(ctx, s.masterId, LONG, true)),
    );
  };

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
    opts: { fourHands?: boolean; male?: boolean; status?: Booking['status']; keep?: Set<number> } = {},
  ): boolean => {
    const r = checkSlot(ctxOf(date), { masterId, startMin, durationMin, fourHands: opts.fourHands ?? false });
    if (!r.ok) return false;
    const before = byDate.get(date) ?? [];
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
    byDate.set(date, [...before, b]);
    if (opts.keep && !bookable(date, opts.keep)) {
      byDate.set(date, before);
      return false;
    }
    planned.push(b);
    return true;
  };
  const earliest = (date: string) => (date === today ? 12 * H : settings.openMin);

  /** Masters who have a LONG four-hands window on the day before any seeded booking. */
  const keepByDate = new Map<string, Set<number>>();
  for (let offset = 0; offset < 14; offset++) {
    const date = addDays(today, offset);
    const ctx = ctxOf(date);
    keepByDate.set(
      date,
      new Set(ctx.shifts.filter((s) => hasSlot(ctx, s.masterId, LONG, true)).map((s) => s.masterId)),
    );
  }
  const keepOf = (date: string) => keepByDate.get(date) ?? new Set<number>();

  // one booking cancelled by the salon, on the first day from today+5 that Мастер 1 works
  // (cancelled bookings never occupy anything, so no guard is needed)
  for (let offset = 5; offset < 14; offset++)
    if (place(addDays(today, offset), masters[0].id, 15 * H, 60, ['armpits', 'bikini'], { status: 'cancelled_salon' }))
      break;

  // Fixed showcase bookings go through the same guard as the random fill, so they can never
  // take away a master's long window whatever weekday `today` falls on.
  // two four-hands bookings, around midday from today+2 and today+9 (next day if that one does not fit)
  for (const first of [2, 9]) {
    fourHands: for (let offset = first; offset < Math.min(first + 4, 14); offset++) {
      const date = addDays(today, offset);
      for (let start = 12 * H; start <= 17 * H; start += 30)
        for (const m of masters)
          if (
            place(date, m.id, start, 120, ['legs_upper', 'legs_lower', 'arms'], { fourHands: true, keep: keepOf(date) })
          )
            break fourHands;
    }
  }
  // one full-body booking, on the first day from today+4 that Мастер 1 works
  fullBody: for (let offset = 4; offset < 14; offset++) {
    const date = addDays(today, offset);
    for (let start = 10 * H; start <= 14 * H; start += 30)
      if (place(date, masters[0].id, start, 180, ['full_body'], { keep: keepOf(date) })) break fullBody;
  }

  // Fill each day to a target table load. Bookings cluster next to each other (mornings a bit
  // busier), and a placement is undone if it would take away a master's last long window.
  for (let offset = 0; offset < 14; offset++) {
    const date = addDays(today, offset);
    const keep = keepOf(date);
    const target = LOAD_MIN + Math.floor(rnd() * LOAD_SPAN);
    for (let attempt = 0; attempt < 300 && tableLoad(ctxOf(date)) < target; attempt++) {
      const ctx = ctxOf(date);
      const open = ctx.shifts.filter(
        (s) => masterBusyMinutes(ctx, s.masterId) < MASTER_CAP * (s.endMin - s.startMin),
      );
      if (open.length === 0) break;
      const sh = pick(rnd, open);
      const m = masters.find((x) => x.id === sh.masterId)!;
      const male = m.doesMale && rnd() < 0.18;
      const dur = male ? pick(rnd, [60, 90, 120]) : pick(rnd, DURATIONS);
      const zones = male ? pick(rnd, MALE_ZONES) : pick(rnd, ZONE_SETS[dur]);
      const from = Math.max(sh.startMin, earliest(date));
      const slots = Math.floor((sh.endMin - dur - from) / 30) + 1;
      if (slots <= 0) continue;
      const own = ctx.bookings.filter((b) => b.status === 'active' && b.masterId === m.id);
      let start: number;
      if (own.length > 0 && rnd() < 0.6) {
        const nb = pick(rnd, own);
        start = rnd() < 0.5 ? nb.startMin + nb.durationMin : nb.startMin - dur;
      } else {
        start = from + Math.floor(rnd() ** 1.4 * slots) * 30; // skewed towards the morning
      }
      if (start >= from) place(date, m.id, start, dur, zones, { male, keep });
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
