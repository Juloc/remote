/* =====================================================================
 * When the microphone of a session goes off by itself, and when it comes back. It is off until the person switches it on. It goes off when the session ends and when nobody has seen the page for a long time; a line that
 * breaks for a moment ends the recording too (the new connection knows nothing of it), but then it goes on by itself, else the person talks on and nobody hears it. Logic without a page
 * (tests/frontend/session/mic-keeper.test.mjs); the recording is stream-audio.js, the sign that it is on is setMicLive of the bands.
 * ===================================================================== */

/** So long the page may be out of sight (another browser tab, another machine in front) with the microphone on: a talk goes on while the person looks something up, a forgotten one ends. */
export const HIDDEN_MS = 10 * 60 * 1000;
/** A line that comes back within this time takes the microphone with it. */
export const BACK_MS = 60 * 1000;

export class MicKeeper {
  /** off(reason): switch it off now. */
  constructor({ off, now = () => Date.now(), later = (f, ms) => setTimeout(f, ms), cancel = (id) => clearTimeout(id) }) { Object.assign(this, { off, now, later, cancel }); this.timer = 0; this.lostAt = 0; }
  /** The page is out of sight (or another machine is in front), or in sight again. */
  seen(on) {
    this.cancel(this.timer); this.timer = 0;
    if (!on) this.timer = this.later(() => { this.timer = 0; this.off('hidden'); }, HIDDEN_MS);
  }
  /** The line broke; wasOn: the microphone was on then. A second break before it came back changes nothing. */
  lost(wasOn) { if (wasOn) this.lostAt = this.now(); }
  /** The person ended the session or switched the microphone off: it does not come back by itself. */
  forget() { this.lostAt = 0; }
  /** Connected again: 'on' (switch it on), 'off' (it was on, but this is a new session or the break was long: tell the person) or '' (it was off). resumed: it is the same session of the machine. */
  back(resumed) {
    const at = this.lostAt; this.lostAt = 0;
    if (!at) return '';
    return resumed && this.now() - at < BACK_MS ? 'on' : 'off';
  }
}
