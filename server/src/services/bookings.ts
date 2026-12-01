import { checkSlot, type DayContext, type Violation } from '../../../shared/availability';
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

const validation = (message: string, violations?: Violation[]) => new BookingError('validation', message, violations);
const violationsText = (vs: Violation[]) => vs.map((v) => v.message).join('; ');

export class BookingService {
  constructor(
    private repo: Repo,
    private notifier: Notifier,
    private clock: () => Date = () => new Date(),
  ) {}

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

    const now = nowMoscow(this.clock());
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
    const b = await this.activeBooking(id);
    const updated = await this.repo.updateBooking(b.id, { status: 'cancelled_salon' });
    await this.notifier.cancelledBySalon(updated);
    return updated;
  }

  async cancelByClient(id: number, phone: string): Promise<Booking> {
    const b = await this.existing(id);
    if (normalizePhone(phone ?? '') !== b.clientPhone) throw new BookingError('forbidden', 'Это не ваша запись');
    if (b.status !== 'active') throw validation('Запись уже отменена');
    const updated = await this.repo.updateBooking(b.id, { status: 'cancelled_client' });
    await this.notifier.salonClientCancelled(updated, await this.master(updated.masterId));
    return updated;
  }

  async reassign(id: number, patch: ReassignPatch): Promise<Booking> {
    const current = await this.activeBooking(id);
    const masters = await this.repo.listMasters();
    const known = (mid: number) => masters.some((m) => m.id === mid);
    if (patch.masterId !== undefined && !known(patch.masterId)) throw validation('Мастер не найден');
    if (typeof patch.secondMasterId === 'number' && !known(patch.secondMasterId)) throw validation('Мастер не найден');

    const updated = await withDateLock(current.date, async () => {
      // re-read inside the lock: the booking may have changed meanwhile
      const b = await this.activeBooking(id);
      const masterId = patch.masterId ?? b.masterId;
      const second = patch.secondMasterId === undefined ? b.secondMasterId : patch.secondMasterId;
      const fourHands = second !== null;
      const r = checkSlot(
        await this.dayContext(b.date),
        {
          masterId,
          startMin: b.startMin,
          durationMin: b.durationMin,
          fourHands,
          excludeBookingId: b.id,
          secondMasterId: second ?? undefined,
        },
        nowMoscow(this.clock()),
      );
      if (!r.ok && !patch.force) throw validation(violationsText(r.violations), r.violations);
      return {
        before: b,
        after: await this.repo.updateBooking(b.id, {
          masterId,
          secondMasterId: fourHands ? r.secondMasterId : null,
          forced: !r.ok,
        }),
      };
    });

    if (updated.after.masterId !== updated.before.masterId)
      await this.notifier.masterChanged(updated.after, masters.find((m) => m.id === updated.after.masterId)!);
    return updated.after;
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
