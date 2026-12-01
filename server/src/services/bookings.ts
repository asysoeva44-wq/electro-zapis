import { checkSlot, type DayContext, type Now, type Violation } from '../../../shared/availability';
import { needsReplacement } from '../../../shared/schedule';
import { addDays, normalizePhone, nowMoscow } from '../../../shared/time';
import type { Booking, Master } from '../../../shared/types';
import { durationOptions, FULL_BODY_MIN, STEP, validateZones, ZONES, type ZoneId } from '../../../shared/zones';
import type { Repo } from '../db/repo';
import { withDateLock } from './lock';
import type { Notifier } from './notify';

export type BookingErrorCode = 'slot_taken' | 'validation' | 'not_found' | 'forbidden';

export class BookingError extends Error {
  constructor(
    public code: BookingErrorCode,
    message: string,
    public violations?: Violation[],
  ) {
    super(message);
    this.name = 'BookingError';
  }
}

export const SLOT_TAKEN_MESSAGE = 'Это время только что заняли, выберите другое';
/** Clients may book today .. today + HORIZON_DAYS - 1 (Moscow). */
export const HORIZON_DAYS = 14;

export interface CreateBookingInput {
  masterId: number;
  date: string;
  startMin: number;
  durationMin: number;
  zones: ZoneId[];
  fourHands: boolean;
  clientName: string;
  clientPhone: string;
  telegramId?: string | null;
  source: 'client' | 'admin';
  force?: boolean;
  secondMasterId?: number;
}

export interface ReassignPatch {
  masterId?: number;
  secondMasterId?: number | null;
  force?: boolean;
}

/** Has the booking already started at Moscow time `now`? */
export const hasStarted = (b: Booking, now: Now): boolean =>
  b.date < now.date || (b.date === now.date && b.startMin <= now.minutes);

const validation = (message: string, violations?: Violation[]) => new BookingError('validation', message, violations);
const violationsText = (vs: Violation[]) => vs.map((v) => v.message).join('; ');

export class BookingService {
  constructor(
    private repo: Repo,
    private notifier: Notifier,
    private clock: () => Date = () => new Date(),
  ) {}

  /** Current Moscow date and minutes, from the injected clock. */
  now(): Now {
    return nowMoscow(this.clock());
  }

  async dayContext(date: string): Promise<DayContext> {
    const [masters, shifts, bookings, settings] = await Promise.all([
      this.repo.listMasters(),
      this.repo.shiftsBetween(date, date),
      this.repo.bookingsOn(date),
      this.repo.getSettings(),
    ]);
    return { date, masters, shifts, bookings, settings };
  }

  async create(input: CreateBookingInput): Promise<Booking> {
    const isClient = input.source === 'client';
    const phone = normalizePhone(input.clientPhone ?? '');
    if (!phone) throw validation('Укажите корректный номер телефона');
    const clientName = (input.clientName ?? '').trim();
    if (!clientName) throw validation('Укажите имя');

    const master = (await this.repo.listMasters()).find((m) => m.id === input.masterId);
    if (!master || (isClient && !master.active)) throw validation('Мастер не найден');

    const zones = input.zones ?? [];
    if (zones.some((z) => !ZONES.some((x) => x.id === z))) throw validation('Неизвестная зона');
    const zoneError = validateZones(zones, master.doesMale);
    if (zoneError) throw validation(zoneError);
    if (!durationOptions(zones).includes(input.durationMin))
      throw validation(
        zones.includes('full_body') && input.durationMin < FULL_BODY_MIN
          ? 'Всё тело — минимум 3 часа'
          : 'Недопустимая длительность',
      );
    if (!Number.isInteger(input.startMin) || input.startMin % STEP !== 0) throw validation('Недопустимое время начала');

    const now = this.now();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date)) throw validation('Недопустимая дата');
    if (isClient && (input.date < now.date || input.date > addDays(now.date, HORIZON_DAYS - 1)))
      throw validation('Дата вне доступного периода записи');

    const booking = await withDateLock(input.date, async () => {
      const ctx = await this.dayContext(input.date);
      const r = checkSlot(
        ctx,
        {
          masterId: master.id,
          startMin: input.startMin,
          durationMin: input.durationMin,
          fourHands: input.fourHands,
          secondMasterId: isClient ? undefined : input.secondMasterId,
        },
        now,
      );
      if (!r.ok) {
        if (isClient) throw new BookingError('slot_taken', SLOT_TAKEN_MESSAGE, r.violations);
        if (!input.force) throw validation(violationsText(r.violations), r.violations);
      }
      return this.repo.insertBooking({
        masterId: master.id,
        secondMasterId: input.fourHands ? r.secondMasterId : null,
        date: input.date,
        startMin: input.startMin,
        durationMin: input.durationMin,
        zones,
        clientName,
        clientPhone: phone,
        telegramId: input.telegramId ?? null,
        source: input.source,
        status: 'active',
        forced: !r.ok,
        adminComment: null,
      });
    });

    await this.notifier.bookingCreated(booking, master);
    if (isClient) await this.notifier.salonNewBooking(booking, master);
    return booking;
  }

  async cancelBySalon(id: number): Promise<Booking> {
    const { date } = await this.existing(id);
    const updated = await withDateLock(date, async () => {
      const b = await this.activeBooking(id);
      return this.repo.updateBooking(b.id, { status: 'cancelled_salon' });
    });
    await this.notifier.cancelledBySalon(updated);
    return updated;
  }

  async cancelByClient(id: number, phone: string): Promise<Booking> {
    const { date } = await this.existing(id);
    const updated = await withDateLock(date, async () => {
      const b = await this.existing(id);
      if (normalizePhone(phone ?? '') !== b.clientPhone) throw new BookingError('forbidden', 'Это не ваша запись');
      if (b.status !== 'active') throw validation('Запись уже отменена');
      if (hasStarted(b, this.now())) throw validation('Эту запись уже нельзя отменить');
      return this.repo.updateBooking(b.id, { status: 'cancelled_client' });
    });
    await this.notifier.salonClientCancelled(updated, await this.master(updated.masterId));
    return updated;
  }

  async reassign(id: number, patch: ReassignPatch): Promise<Booking> {
    const { date } = await this.existing(id);
    const result = await withDateLock(date, async () => {
      // read inside the lock: a cancelled booking is rejected before anything is patched or sent
      const b = await this.activeBooking(id);
      const ctx = await this.dayContext(b.date);
      const masterId = patch.masterId ?? b.masterId;
      const primaryChanges = masterId !== b.masterId;
      const target = ctx.masters.find((m) => m.id === masterId);
      if (!target) throw validation('Мастер не найден');
      if (primaryChanges) {
        if (!target.active) throw validation('Мастер не работает в салоне');
        const zoneError = validateZones(b.zones, target.doesMale);
        if (zoneError) throw validation(zoneError);
      }
      if (typeof patch.secondMasterId === 'number' && !ctx.masters.some((m) => m.id === patch.secondMasterId))
        throw validation('Мастер не найден');

      const fourHands = (patch.secondMasterId === undefined ? b.secondMasterId : patch.secondMasterId) !== null;
      let second: number | undefined;
      if (typeof patch.secondMasterId === 'number') second = patch.secondMasterId;
      else if (patch.secondMasterId === undefined && b.secondMasterId !== null)
        // when the primary moves, a second master who lost the shift is re-picked instead of kept
        second = primaryChanges && needsReplacement(b, ctx.shifts).second ? undefined : b.secondMasterId;

      const r = checkSlot(
        ctx,
        { masterId, startMin: b.startMin, durationMin: b.durationMin, fourHands, excludeBookingId: b.id, secondMasterId: second },
        this.now(),
      );
      if (!r.ok && !patch.force) throw validation(violationsText(r.violations), r.violations);
      const after = await this.repo.updateBooking(b.id, {
        masterId,
        secondMasterId: fourHands ? r.secondMasterId : null,
        forced: !r.ok,
      });
      return { after, target, primaryChanges };
    });

    if (result.primaryChanges) await this.notifier.masterChanged(result.after, result.target);
    return result.after;
  }

  private async existing(id: number): Promise<Booking> {
    const b = await this.repo.bookingById(id);
    if (!b) throw new BookingError('not_found', 'Запись не найдена');
    return b;
  }

  private async activeBooking(id: number): Promise<Booking> {
    const b = await this.existing(id);
    if (b.status !== 'active') throw validation('Запись уже отменена');
    return b;
  }

  private async master(id: number): Promise<Master> {
    const m = (await this.repo.listMasters()).find((x) => x.id === id);
    if (!m) throw new Error(`Master ${id} not found`);
    return m;
  }
}
