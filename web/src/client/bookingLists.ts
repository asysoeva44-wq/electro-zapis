interface Timed {
  date: string;
  startMin: number;
}

/** Splits bookings by Moscow "now": upcoming soonest first, past newest first. */
export function splitBookings<T extends Timed>(list: T[], now: { date: string; minutes: number }) {
  const isUpcoming = (b: T) => b.date > now.date || (b.date === now.date && b.startMin >= now.minutes);
  const asc = (a: T, b: T) => a.date.localeCompare(b.date) || a.startMin - b.startMin;
  return {
    upcoming: list.filter(isUpcoming).sort(asc),
    past: list.filter((b) => !isUpcoming(b)).sort((a, b) => asc(b, a)),
  };
}
