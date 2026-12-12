/* The machine's load (docs/PLAN-SESSION-UI.md, "Info"): asked of the agent door every 3 s while the page is visible and the session is connected, 30 s of rest after an error, nothing without an agent. No DOM; the timers
 * are given (tests/frontend/session/sysinfo.test.mjs).
 *   call('sysinfo') -> { available, body } | null     (null: the door failed)
 *   onData(loads | null)                               loads = { cpu, ram, disk }; null when there is no agent */
import { loadPercents, SYS_POLL_MS, SYS_PAUSE_MS } from './info.js';

export class SysPoll {
  constructor({ call, connected, visible, onData, timers = { setTimeout: (f, ms) => setTimeout(f, ms), clearTimeout: (h) => clearTimeout(h) } }) {
    Object.assign(this, { call, isConnected: connected, isVisible: visible, onData, timers });
    this.gen = 0; this.handle = null; this.running = false;
  }
  /** Begins (the agent is there). */
  start() { if (this.running) return; this.running = true; this.next(0); }
  /** Ends (no agent, or the session ended). */
  stop() { this.running = false; this.gen++; this.timers.clearTimeout(this.handle); this.handle = null; this.onData(null); }
  next(ms) { const gen = this.gen; this.timers.clearTimeout(this.handle); this.handle = this.timers.setTimeout(() => { if (gen === this.gen && this.running) this.tick(gen); }, ms); }
  async tick(gen) {
    if (!this.isVisible() || !this.isConnected()) return this.next(SYS_POLL_MS);       // nothing is asked in the background or while not connected; looking again is free
    let r = null;
    try { r = await this.call('sysinfo'); } catch { r = null; }
    if (gen !== this.gen || !this.running) return;
    if (!r || !r.available || !r.body) return this.next(SYS_PAUSE_MS);                  // an error or no answer: rest
    this.onData(loadPercents(r.body));
    this.next(SYS_POLL_MS);
  }
}
