/* The machine's load (docs/DECISIONS.md 54): asked of the server every 5 s while the page is visible and the session is connected, 30 s of rest after an error or when nothing is known (no agent, no open terminal to ask over: one may
 * come later). No DOM; the timers are given (tests/frontend/session/sysinfo.test.mjs).
 *   call() -> the body of /api/remote/load | null     (null: it failed; what is shown stays and grows old)
 *   onData(load | null)                                load as info.js loadOf gives it */
import { loadOf, SYS_POLL_MS, SYS_PAUSE_MS } from './info.js';

export class SysPoll {
  constructor({ call, connected, visible, onData, timers = { setTimeout: (f, ms) => setTimeout(f, ms), clearTimeout: (h) => clearTimeout(h) } }) {
    Object.assign(this, { call, isConnected: connected, isVisible: visible, onData, timers });
    this.gen = 0; this.handle = null; this.running = false;
  }
  start() { if (this.running) return; this.running = true; this.next(0); }
  /** Ends (the session ended). */
  stop() { this.running = false; this.gen++; this.timers.clearTimeout(this.handle); this.handle = null; this.onData(null); }
  next(ms) { const gen = this.gen; this.timers.clearTimeout(this.handle); this.handle = this.timers.setTimeout(() => { if (gen === this.gen && this.running) this.tick(gen); }, ms); }
  async tick(gen) {
    if (!this.isVisible() || !this.isConnected()) return this.next(SYS_POLL_MS);       // nothing is asked in the background or while not connected; looking again is free
    let r = null;
    try { r = await this.call(); } catch { r = null; }
    if (gen !== this.gen || !this.running) return;
    if (!r) return this.next(SYS_PAUSE_MS);
    const load = loadOf(r);
    this.onData(load);
    this.next(load ? SYS_POLL_MS : SYS_PAUSE_MS);
  }
}
