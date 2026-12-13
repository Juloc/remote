/* =====================================================================
 * Reattaching a terminal that ran in tmux ("keeps running") after the connection dropped (as JulOS 0.37 did, terminal-session.js): the work lives on the target, so a new connection attaches to it again.
 * Pure logic without a DOM (tests/frontend/session/reattach.test.mjs): which ends are a drop, how many tries and how long to wait between them. After the last try the page shows the Reconnect button.
 * ===================================================================== */

/** Server end codes that mean "the line is gone, try again" (SshProtocol: busy, timeout, connect failed, unreachable). */
export const RETRY_CODES = new Set([513, 514, 515, 520]);
export const MAX_TRIES = 5;
const FIRST_MS = 1500, LONGEST_MS = 15000;

/** The wait before try n (1 based): 1.5 s, 3 s, 6 s, 12 s, then 15 s. */
export function delayFor(n) { return Math.min(LONGEST_MS, FIRST_MS * 2 ** Math.max(0, n - 1)); }

/** Was the end a drop of the line (and not the shell ending, a refused login or a changed host key)? state: 'closed' | 'error'; info: { code, fatal, dialog }. */
export function isDrop(state, info = {}) {
  if (info.dialog || info.fatal) return false;
  if (state === 'closed') return !info.code || RETRY_CODES.has(info.code);
  return state === 'error';
}

export class Reattach {
  constructor(max = MAX_TRIES) { this.max = max; this.tries = 0; }
  /** The page is connected again: the count starts anew. */
  reset() { this.tries = 0; }
  /**
   * What to do after an end: { n, max, delay } for the next try, or null (no reattach: the session did not run in tmux, the end was meant, the login is typed on the page and so is not held, it was no drop, or the tries are used up).
   * a: { keep (the server said tmux), state, info, intentional, canAsk (a login typed on the page: not kept, so no silent retry) }
   */
  next(a) {
    if (!a.keep || a.intentional || a.canAsk || !isDrop(a.state, a.info)) return null;
    if (this.tries >= this.max) return null;
    this.tries++;
    return { n: this.tries, max: this.max, delay: delayFor(this.tries) };
  }
}
