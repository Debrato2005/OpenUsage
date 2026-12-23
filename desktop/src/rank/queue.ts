// The board worker does one thing at a time. Rank, Leagues and membership share this queue so none sees busy.
let tail: Promise<unknown> = Promise.resolve();
export function serial<T>(task: () => Promise<T>): Promise<T> {
  const next = tail.then(task, task);
  tail = next.catch(() => undefined);
  return next;
}
