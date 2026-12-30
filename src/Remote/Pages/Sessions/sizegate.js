/* =====================================================================
 * When may the size of the remote machine change (SizeGate) and how big does it want to be (remoteSize, k). No browser in here: tests/frontend/session/sizegate.test.mjs, size.test.mjs.
 * Moved from JulOS (layoutlog.js SizeGate; app.js 1310-1318, 652, 1457). Every change of the size rebuilds the picture of the machine, so a change is sent only when it is real (a tolerance of
 * 8 x 16 device pixels), after the wanted size has stayed the same for settleMs (a keyboard animation, an address bar), at most once a second, and with an emergency brake against a loop
 * (at most stormMax changes in stormWindow, then stormPause of quiet).
 * ===================================================================== */

export class SizeGate {
  constructor({ tolW = 8, tolH = 16, minGap = 1000, stormMax = 6, stormWindow = 20000, stormPause = 4000, settleMs = 0 } = {}) {
    Object.assign(this, { tolW, tolH, minGap, stormMax, stormWindow, stormPause, settleMs });
    this.times = []; this.lastSendAt = -Infinity; this.pend = null;
  }
  #near(a, b) { return Math.abs(a.w - b.w) <= this.tolW && Math.abs(a.h - b.h) <= this.tolH; }
  /** Reports the size wanted right now (at every change of the area); when it changes the settling starts again. */
  observe(now, want) { if (!this.pend || !this.#near(want, this.pend)) this.pend = { w: want.w, h: want.h, since: now }; }
  /** want and last are {w,h} in device pixels. Answer: {action:'send'} | {action:'skip',why} | {action:'wait',why,delay}. */
  decide(now, want, last, { force = false, holdUntil = 0 } = {}) {
    if (force) return { action: 'send' };
    if (this.#near(want, last)) { this.pend = null; return { action: 'skip', why: 'tol' }; }
    this.observe(now, want);
    const stable = now - this.pend.since;
    if (stable < this.settleMs) return { action: 'wait', why: 'settle', delay: this.settleMs - stable + 20 };
    if (holdUntil > now) return { action: 'wait', why: 'hold', delay: holdUntil - now + 30 };
    const since = now - this.lastSendAt;
    if (since < this.minGap) return { action: 'wait', why: 'gap', delay: this.minGap - since + 20 };
    this.times = this.times.filter((t) => now - t < this.stormWindow);
    if (this.times.length >= this.stormMax) return { action: 'wait', why: 'storm', delay: this.stormPause, n: this.times.length };
    return { action: 'send' };
  }
  sent(now) { this.times.push(now); this.lastSendAt = now; this.pend = null; }
}

/** So long the area must stand still before the machine is asked for its size. */
export const SETTLE_MS = 400;
/** The same area, zoom and cut as when the size was asked for; the scale factor of the monitor is left out on purpose. */
export const sameArea = (a, b) => !!a && !!b && Math.abs(a.w - b.w) <= 2 && Math.abs(a.h - b.h) <= 2 && a.k === b.k && a.cut === b.cut;

/** Smaller than this no person works in a window: it is minimised (JulOS hides it, its frame then measures 0 x 0) or only just opening. */
export const AREA_MIN_W = 160, AREA_MIN_H = 100;
export const realArea = (a) => !!a && a.w >= AREA_MIN_W && a.h >= AREA_MIN_H;
/**
 * The area to reckon with: the one now, or while there is none the last real one the window stood at. So a minimised window asks the machine for nothing, and coming back is no change at all. A desk may let the window
 * shrink before it hides it (its animation): a size that stood for less than JUMP_MS is one it only passed through and is not kept.
 */
export class LastArea {
  constructor(first = { w: 1280, h: 800 }) { this.last = this.stood = first; this.since = null; this.gone = false; }
  of(area, now = Date.now()) {
    const was = this.gone; this.gone = !realArea(area);
    if (this.gone) { if (!was && this.since !== null && now - this.since < JUMP_MS) this.last = this.stood; return this.last; }
    if (this.since === null) this.stood = area;
    if (this.since === null || area.w !== this.last.w || area.h !== this.last.h) { if (this.since !== null && now - this.since >= JUMP_MS) this.stood = this.last; this.last = area; this.since = now; }
    return this.last;
  }
}

/**
 * Does the person pull at the window? A jump (snapped, maximised, an animation of the desk) is over within JUMP_MS, a pull changes the area for longer. A page never sees an edge being let go, but while a window is
 * pulled no pointer comes into the page: so the first pointer (letGo) is the sign, or PULL_MS without a change.
 */
export const JUMP_MS = 350, PULL_MS = 1500;
export class Pull {
  constructor() { this.first = -Infinity; this.last = -Infinity; }
  /** The area changed: how long it must stand still before the machine is asked. */
  changed(now) { if (now - this.last > PULL_MS) this.first = now; this.last = now; return this.pulling() ? PULL_MS : SETTLE_MS; }
  pulling() { return this.last - this.first > JUMP_MS; }
  /** A pointer without a pressed button is in the page: true when that ended a pull (ask now). */
  letGo() { const was = this.pulling(); this.first = this.last = -Infinity; return was; }
}

/**
 * What the person is told while the machine changes its size: nothing for the first moment (most changes are over by then), then that the picture is being fitted, and after FAIL_MS that it did not work. A machine that never
 * took a size (a Mac) says nothing: it keeps its own, that is no failure. show(state) gets 'wait', 'failed' or null.
 */
export const TELL_AFTER_MS = 350, FAIL_AFTER_MS = 8000;
export class SizeWait {
  constructor(show, { set = (f, ms) => setTimeout(f, ms), clear = (t) => clearTimeout(t) } = {}) { Object.assign(this, { show, set, clear }); this.timers = []; this.told = null; }
  #tell(state) { if (this.told === state) return; this.told = state; this.show(state); }
  asked(follows) { this.end(); if (follows) this.timers = [this.set(() => this.#tell('wait'), TELL_AFTER_MS), this.set(() => this.#tell('failed'), FAIL_AFTER_MS)]; }
  /** The new picture is there, or the connection is gone (that has its own words). */
  end() { for (const t of this.timers) this.clear(t); this.timers = []; this.#tell(null); }
}

/** The first seconds: the machine builds its first picture, and every size sent now restarts it. Until the first frame (or this long) nothing is sent. */
export const FIRST_FRAME_WAIT_MS = 6000;
export const waitsForFirstFrame = (now, connectedAt, frameSeen) => !frameSeen && now - connectedAt < FIRST_FRAME_WAIT_MS;

export const K_MIN = 0.35, K_MAX = 1.8;
export const clampK = (k) => Math.min(K_MAX, Math.max(K_MIN, Number.isFinite(k) ? k : 1));

/** On a computer (fine pointer, wide screen) the machine stands 1:1 on the screen, a picture asked for at 80 % and pulled up is soft; on a phone 0.8 (content a little larger). */
export const defaultK = ({ fine, wide }) => (fine && wide ? 1 : 0.8);

const KEY = 'rs.k.';
/** k of a connection (remote pixels per screen pixel, smaller = larger content), kept per connection in this browser; clamped whatever is stored. */
export function loadK(storage, id, fallback) {
  try { const v = parseFloat(storage.getItem(KEY + id)); if (Number.isFinite(v)) return clampK(v); } catch { /* none kept */ }
  return clampK(fallback);
}
export function saveK(storage, id, k) { try { storage.setItem(KEY + id, String(clampK(k))); } catch { /* kept for this page only */ } }

/** The size to ask the machine for: the stage (CSS pixels) x devicePixelRatio x k, in multiples of 4 wide and 2 high, never under 400 x 300. A smaller window asks for more in its own shape, so the whole picture is seen, only smaller (else its lower part was cut off). */
export function remoteSize({ stage, dpr = 1, k = 1 }) {
  const w = stage.w * dpr * k, h = stage.h * dpr * k, more = w > 0 && h > 0 ? Math.min(4, Math.max(1, 400 / w, 300 / h)) : 1;
  return { w: Math.max(400, Math.floor((w * more) / 4 + 1e-6) * 4), h: Math.max(300, Math.floor((h * more) / 2 + 1e-6) * 2) };
}

/**
 * How many pixels of the whole picture the page wants (message 19): what would be asked of the machine (k = 1 for a fixed resolution, which is not asked for) times the zoom a person
 * has on the picture. A machine that keeps its size is made smaller on the server to this.
 */
export function viewSize({ stage, dpr = 1, k = 1, zoom = 1, pinned = false, vm = (s) => s }) {
  const base = vm(remoteSize({ stage, dpr, k: pinned ? 1 : k })), z = zoom > 1 ? zoom : 1;
  return { w: Math.min(65535, Math.round(base.w * z)), h: Math.min(65535, Math.round(base.h * z)) };
}

/** A machine that keeps its own size (a Mac, a VNC server that cannot resize): some seconds after a size was asked for the picture still has another one. The server's grace for it is 5 s. */
export const KEEPS_AFTER_MS = 5500;
export const keepsItsSize = ({ pic, asked, since }) => since >= KEEPS_AFTER_MS && pic.w > 0 && pic.h > 0 && !!asked && !tookSize(pic, asked);
/** The picture has the size that was asked for (rounded by the machine). */
export const tookSize = (pic, asked) => pic.w > 0 && !!asked && Math.abs(pic.w - asked.w) <= 8 && Math.abs(pic.h - asked.h) <= 16;

/** Which part of the picture (its box on the screen) lies in the stage, as shares of the picture 0 to 1; null when none does. Both boxes: {left, top, right, bottom}. */
export function seenPart(picture, stage) {
  const w = picture.right - picture.left, h = picture.bottom - picture.top;
  if (!(w > 0 && h > 0)) return null;
  const share = (v) => Math.min(1, Math.max(0, v));
  const p = { l: share((stage.left - picture.left) / w), t: share((stage.top - picture.top) / h), r: share((stage.right - picture.left) / w), b: share((stage.bottom - picture.top) / h) };
  return p.l < p.r && p.t < p.b ? p : null;
}
const samePart = (a, b) => a === b || (!!a && !!b && ['l', 't', 'r', 'b'].every((k) => Math.abs(a[k] - b[k]) < 0.02));

/** Sends the view when it has stood for a moment and differs from what went last. want() is {w,h,part}, or null while nothing can be sent. */
export class ViewReport {
  constructor(want, send, { now = () => Date.now(), set = (f, ms) => setTimeout(f, ms), clear = (t) => clearTimeout(t) } = {}) {
    Object.assign(this, { want, send, now, set, clear });
    this.last = null; this.timer = 0; this.due = 0;
  }
  /** A new connection: the server knows nothing yet. */
  reset() { this.clear(this.timer); this.last = null; this.due = 0; }
  /** Later calls never shorten a wait that is longer (the first one after connecting leaves the machine time to take the asked size). */
  schedule(delay = 300) {
    const now = this.now();
    this.due = Math.max(this.due, now + delay);
    this.clear(this.timer);
    this.timer = this.set(() => this.flush(), this.due - now);
  }
  flush() {
    this.due = 0;
    const v = this.want();
    if (!v || (this.last && Math.abs(v.w - this.last.w) <= 8 && Math.abs(v.h - this.last.h) <= 16 && samePart(v.part, this.last.part))) return;
    this.last = v; this.send(v);
  }
}

/* ---------- the zoom of the machine's display: it changes k, i.e. the resolution asked for (not the optical zoom of the view) ---------- */
export const ZOOM_PERCENTS = [75, 100, 125, 150, 175, 200];
/** 100 % is k = 1 (the machine's pixels 1:1 on the screen); 200 % is k = 0.5 (half the pixels, shown twice as large). */
export const zoomPercent = (k) => Math.round(100 / k);
export const kForPercent = (p) => clampK(100 / p);
/** A pinch: spreading (ratio above 1) makes the content larger, so k smaller. k0 is k when the pinch began. */
export const ZOOM_STEP = 1.12;
/** One step of the zoom buttons: out = the picture gets smaller (more of the machine fits), in = bigger. k is remote pixels per screen pixel, so out is k x 1.12 and in is k / 1.12, kept between K_MIN and K_MAX. */
export const stepK = (k, dir) => clampK(dir === 'out' ? k * ZOOM_STEP : k / ZOOM_STEP);
export const pinchK = (k0, ratio) => clampK(k0 / (ratio > 0 ? ratio : 1));

const QKEY = 'rs.q.';
/** The frame rate of a connection (the mode of perf.js), kept per connection in this browser; normalize makes anything unknown 'auto'. */
export function loadQuality(storage, id, normalize) { try { return normalize(storage.getItem(QKEY + id)); } catch { return normalize(null); } }
export function saveQuality(storage, id, q) { try { storage.setItem(QKEY + id, q); } catch { /* kept for this page only */ } }
/** What the page posts for a ticket. quality: the level of this device, so RDP can ask for fewer colours when it connects (perf.js 'fast'). */
export const ticketRequest = ({ connection, sid, login, size, acceptCert, forgetCert, quality }) =>
  ({ connection, sid, password: login.password || undefined, username: login.username, domain: login.domain, width: size.w, height: size.h, acceptCert: acceptCert || undefined, forgetCert: forgetCert || undefined, quality });
