/* =====================================================================
 * Reattaching a terminal that ran in tmux ("keeps running") after the connection dropped (as JulOS 0.37 did, terminal-session.js): the work lives on the target, so a new connection attaches to it again.
 * Pure logic without a DOM (tests/frontend/session/reattach.test.mjs): which ends are a drop, how long it is tried and how long to wait between tries, and what to do when the page comes back. After that the page shows the Reconnect button.
 * ===================================================================== */

/** Server end codes that mean "the line is gone, try again" (SshProtocol: busy, timeout, connect failed, unreachable). */
export const RETRY_CODES = new Set([513, 514, 515, 520]);
export const KEEP_MS = 600_000;            // so long it is tried after a drop (the target keeps the session anyway)
const HANGING_MS = 10000;                  // a try older than this when the page comes back is started again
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
  constructor(windowMs = KEEP_MS, now = () => Date.now()) { this.windowMs = windowMs; this.now = now; this.reset(); }
  /** The page is connected again (or the person asks): the time starts anew. */
  reset() { this.tries = 0; this.since = 0; }
  /**
   * What to do after an end: { n, delay } for the next try, or null (no reattach: the session did not run in tmux, the end was meant, the login is typed on the page and so is not held, it was no drop, or the time is over).
   * a: { keep (the server said tmux), state, info, intentional, canAsk (a login typed on the page: not kept, so no silent retry) }
   */
  next(a) {
    if (!a.keep || a.intentional || a.canAsk || !isDrop(a.state, a.info)) return null;
    this.since ||= this.now();
    const left = this.windowMs - (this.now() - this.since);
    if (left <= 0) return null;
    this.tries++;
    return { n: this.tries, delay: Math.min(delayFor(this.tries), left) };
  }
}

/**
 * The page is visible again, or the browser says it is online. 'probe': the line looks up, ask whether it still is. 'try': attach again at once, also after the time is over. null: leave it.
 * s: { connected, keep, everConnected, dropped (the last end was a drop), trying (ms the running try is old, or null), intentional, canAsk }
 */
export function onReturn(s) {
  if (s.connected) return 'probe';
  if (!s.keep || !s.everConnected || !s.dropped || s.intentional || s.canAsk) return null;
  return s.trying !== null && s.trying < HANGING_MS ? null : 'try';
}
