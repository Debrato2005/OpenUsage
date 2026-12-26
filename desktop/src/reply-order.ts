/** Tells which replies still count, because a slow one can come after a newer one.
 * `ask` marks the start of a read and gives the check for its reply. After `changed`, no read that started before counts. */
export function replyOrder() {
  let asked = 0, settled = 0;
  return {
    ask() {
      const own = ++asked;
      return () => { if (own <= settled) return false; settled = own; return true; };
    },
    changed() { settled = asked; },
  };
}
