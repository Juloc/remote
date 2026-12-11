/* =====================================================================
 * The window bar's state and its timing, without a DOM (tests/frontend/session/winbar.test.mjs). Moved from JulOS 0.37 (app.js startWindowBar, pollWindows).
 * The agent of the machine answers only after the remote desktop has started it, which is after the first picture: one question at connect comes too early, so there are 12 tries 5 s apart.
 * Once there is an agent the windows are asked every 2 s while the page is visible and the session is connected (nothing in the background).
 *   call(op, extra) -> { available, body } | null     (the agent door, SessionPage.js)
 *   onChange(state)                                     state = { available, windows, mode, workarea, apps }
 * ===================================================================== */
export const PROBE_TRIES = 12, PROBE_MS = 5000, PROBE_SLOW_MS = 30000, POLL_MS = 2000;

export class WindowBar {
  constructor({ call, connected, visible, onChange, timers = { setTimeout: (f, ms) => setTimeout(f, ms), clearTimeout: (h) => clearTimeout(h), setInterval: (f, ms) => setInterval(f, ms), clearInterval: (h) => clearInterval(h) } }) {      // wrapped: the browser's own ones refuse to run as methods of another object
    Object.assign(this, { call, isConnected: connected, isVisible: visible, onChange, timers });
    this.state = { available: false, windows: [], mode: 'desktop', workarea: null, apps: null };
    this.gen = 0; this.probeTimer = null; this.pollTimer = null; this.polling = false; this.again = false;
  }
  /** Asks whether there is an agent; no: again in 5 s (12 tries); yes: starts polling. */
  async start(tries = 0) {
    this.stop();
    const gen = this.gen;
    const h = await this.call('health');
    if (gen !== this.gen) return;
    this.state.available = !!(h && h.available);
    this.onChange(this.state);
    if (!this.state.available) { this.scheduleProbe(gen, tries); return; }
    this.poll();
    this.pollTimer = this.timers.setInterval(() => this.poll(), POLL_MS);
  }
  /** Next try: 5 s apart for 12 tries, then every 30 s for good; while the page is hidden nothing is asked (the timer only looks again). Only stop() ends it. */
  scheduleProbe(gen, tries) {
    const ms = tries < PROBE_TRIES ? PROBE_MS : PROBE_SLOW_MS;
    this.probeTimer = this.timers.setTimeout(() => {
      if (gen !== this.gen || !this.isConnected()) return;
      if (!this.isVisible()) { this.scheduleProbe(gen, tries); return; }
      this.start(tries + 1);
    }, ms);
  }
  stop() {
    this.gen++;
    this.timers.clearTimeout(this.probeTimer); this.timers.clearInterval(this.pollTimer); this.probeTimer = this.pollTimer = null; this.polling = false; this.again = false;
    this.state.windows = []; this.state.workarea = null;
  }
  async poll() {
    if (!this.state.available || !this.isConnected() || !this.isVisible()) return;
    if (this.polling) { this.again = true; return; }                    // one question at a time: an older answer never overwrites a newer one; the asker gets one more round after it
    this.polling = true;
    const gen = this.gen;
    try { await this.pollOnce(gen); }
    finally { if (gen === this.gen) { this.polling = false; if (this.again) { this.again = false; this.poll(); } } }
  }
  async pollOnce(gen) {
    const r = await this.call('windows');
    if (gen !== this.gen) return;
    if (!r || !r.available) { this.state.available = false; this.stop(); this.onChange(this.state); this.start(); return; }       // the agent went away: the bar goes, the probe asks again
    if (!r.body) return;
    this.state.windows = (Array.isArray(r.body.windows) ? r.body.windows : []).filter((w) => w && Number.isSafeInteger(w.id) && w.id >= 0);
    this.state.mode = r.body.mode === 'apps' ? 'apps' : 'desktop';
    this.state.workarea = r.body.workarea || null;
    this.onChange(this.state);
  }
  /** The programs of the machine (once, when the person wants to start one). */
  async loadApps() {
    if (this.state.apps) return this.state.apps;
    const r = await this.call('apps');
    if (!r || !r.available || !r.body) return [];                       // failed or timed out: not cached, the next open asks again
    const list = Array.isArray(r.body.apps) ? r.body.apps : Array.isArray(r.body) ? r.body : [];
    this.state.apps = list.filter((a) => a && typeof a.id === 'string' && typeof a.name === 'string');
    return this.state.apps;
  }
}
