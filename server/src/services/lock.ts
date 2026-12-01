const tails = new Map<string, Promise<unknown>>();

/** Runs fn after every earlier fn for the same date has settled (in-process mutex). */
export function withDateLock<T>(date: string, fn: () => Promise<T>): Promise<T> {
  const prev = tails.get(date) ?? Promise.resolve();
  const run = prev.then(fn, fn);
  const tail = run.then(
    () => undefined,
    () => undefined,
  );
  tails.set(date, tail);
  void tail.then(() => {
    if (tails.get(date) === tail) tails.delete(date);
  });
  return run;
}
