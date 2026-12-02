/** Working days after `date`, in the order the day strip shows them. */
export function laterWorkingDays(days: { date: string; working: boolean }[], date: string): string[] {
  return days.filter((d) => d.working && d.date > date).map((d) => d.date);
}

/**
 * The first of `dates` that has free slots, asking one day at a time and stopping at the first hit.
 * Null when none has slots or the search was cancelled.
 */
export async function findNearestFree(
  dates: string[],
  slotsFor: (date: string) => Promise<number[]>,
  cancelled: () => boolean = () => false,
): Promise<string | null> {
  for (const d of dates) {
    if (cancelled()) return null;
    const slots = await slotsFor(d);
    if (cancelled()) return null;
    if (slots.length > 0) return d;
  }
  return null;
}
