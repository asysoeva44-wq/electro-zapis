import { addDays, nowMoscow } from '../../../shared/time';
import type { Repo } from '../db/repo';
import type { Notifier } from './notify';

/** Reminders go out from 12:00 Moscow the day before. */
const REMINDER_FROM_MIN = 12 * 60;

/** Sends tomorrow's reminders once; returns how many were sent. Safe to call repeatedly. */
export async function runReminders(repo: Repo, notifier: Notifier, now: Date): Promise<number> {
  const moscow = nowMoscow(now);
  if (moscow.minutes < REMINDER_FROM_MIN) return 0;
  const due = await repo.dueReminders(addDays(moscow.date, 1));
  if (due.length === 0) return 0;
  const masters = await repo.listMasters();
  let sent = 0;
  for (const b of due) {
    const master = masters.find((m) => m.id === b.masterId);
    if (!master || !(await repo.claimReminder(b.id))) continue;
    await notifier.reminder(b, master);
    sent++;
  }
  return sent;
}
