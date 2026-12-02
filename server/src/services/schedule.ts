import { checkSlot, pickSecondMaster, type DayContext } from '../../../shared/availability';
import { copyWeekShifts, needsReplacement, weekDates } from '../../../shared/schedule';
import { addDays } from '../../../shared/time';
import type { Booking } from '../../../shared/types';
import { validateZones } from '../../../shared/zones';
import type { Repo } from '../db/repo';
import { BookingError, hasStarted, type BookingService } from './bookings';
import { withDateLock } from './lock';

/** How far ahead the replacement screen looks. */
const REPLACEMENT_WINDOW_DAYS = 60;

export class ScheduleService {
  constructor(
    private repo: Repo,
    private bookings: BookingService,
  ) {}

  async setShift(
    masterId: number,
    date: string,
    shift: { startMin: number; endMin: number } | null,
  ): Promise<{ affected: Booking[] }> {
    if (shift && !(shift.startMin < shift.endMin)) throw new BookingError('validation', 'Неверный интервал смены');
    return withDateLock(date, async () => {
      if (shift) await this.repo.upsertShift({ masterId, date, ...shift });
      else await this.repo.deleteShift(masterId, date);
      return { affected: await this.resolveDay(date, masterId) };
    });
  }

  async copyWeek(fromMonday: string): Promise<{ affected: Booking[] }> {
    const nextMonday = addDays(fromMonday, 7);
    const current = await this.repo.shiftsBetween(fromMonday, addDays(fromMonday, 6));
    await this.repo.replaceWeekShifts(nextMonday, copyWeekShifts(current, fromMonday));
    const affected: Booking[] = [];
    for (const date of weekDates(nextMonday)) affected.push(...(await withDateLock(date, () => this.resolveDay(date))));
    return { affected };
  }

  async replacements(fromDate: string): Promise<{ booking: Booking; candidates: number[] }[]> {
    const to = addDays(fromDate, REPLACEMENT_WINDOW_DAYS);
    const [bookings, shifts] = await Promise.all([
      this.repo.bookingsBetween(fromDate, to),
      this.repo.shiftsBetween(fromDate, to),
    ]);
    const now = this.bookings.now();
    const needing = bookings.filter((b) => {
      if (hasStarted(b, now)) return false;
      const nr = needsReplacement(b, shifts);
      return nr.primary || nr.second;
    });
    const contexts = new Map<string, DayContext>();
    const out: { booking: Booking; candidates: number[] }[] = [];
    for (const b of needing) {
      if (!contexts.has(b.date)) contexts.set(b.date, await this.bookings.dayContext(b.date));
      const ctx = contexts.get(b.date)!;
      // a second master who lost the shift is not kept: checkSlot picks a free one
      const keepSecond = b.secondMasterId !== null && !needsReplacement(b, ctx.shifts).second;
      const candidates = ctx.masters
        .filter((m) => m.active && m.id !== b.masterId && validateZones(b.zones, m.doesMale) === null)
        .filter(
          (m) =>
            checkSlot(ctx, {
              masterId: m.id,
              startMin: b.startMin,
              durationMin: b.durationMin,
              fourHands: b.secondMasterId !== null,
              secondMasterId: keepSecond ? b.secondMasterId! : undefined,
              excludeBookingId: b.id,
            }).ok,
        )
        .map((m) => m.id);
      out.push({ booking: b, candidates });
    }
    return out;
  }

  async bulkReassign(bookingIds: number[], toMasterId: number): Promise<{ moved: number[]; skipped: number[] }> {
    const moved: number[] = [];
    const skipped: number[] = [];
    for (const id of bookingIds) {
      try {
        await this.bookings.reassign(id, { masterId: toMasterId });
        moved.push(id);
      } catch (e) {
        if (!(e instanceof BookingError)) throw e;
        skipped.push(id);
      }
    }
    return { moved, skipped };
  }

  /**
   * Re-picks lost second masters on `date` and returns the active, not yet started bookings that
   * still need a replacement (only those involving `masterId`, when given). Call inside the date lock.
   */
  private async resolveDay(date: string, masterId?: number): Promise<Booking[]> {
    const ctx = await this.bookings.dayContext(date);
    const now = this.bookings.now();
    const affected: Booking[] = [];
    for (const original of ctx.bookings) {
      if (original.status !== 'active') continue;
      if (masterId !== undefined && original.masterId !== masterId && original.secondMasterId !== masterId) continue;
      const nr = needsReplacement(original, ctx.shifts);
      if (nr.second && !nr.primary) {
        const others = { ...ctx, bookings: ctx.bookings.filter((x) => x.id !== original.id) };
        const second = pickSecondMaster(others, original.masterId, original.startMin, original.durationMin);
        if (second !== null) {
          const updated = await this.repo.updateBooking(original.id, { secondMasterId: second });
          ctx.bookings = ctx.bookings.map((x) => (x.id === updated.id ? updated : x));
          continue;
        }
      }
      // same rule as the Replacements screen: a booking that already started is not offered
      if ((nr.primary || nr.second) && !hasStarted(original, now)) affected.push(original);
    }
    return affected;
  }
}
