// The board worker serves one read at a time. Rank and Leagues share this queue so neither sees busy.
let tail: Promise<unknown> = Promise.resolve();
export function serial<T>(task: () => Promise<T>): Promise<T> {
  const next = tail.then(task, task);
  tail = next.catch(() => undefined);
  return next;
}
