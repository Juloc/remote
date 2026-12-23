/* =====================================================================
 * Full screen shows only the picture, as the immersive window of JulOS 0.37 (desktop.js): the bars lie over it, out of sight, and come in when the mouse rests at the edge they belong to. The bar needs no
 * key, for all keys belong to the machine. The decisions without a page are in EdgePeek (tests/frontend/session/full-picture.test.mjs).
 * ===================================================================== */
export const EDGE = 2, DWELL_MS = 300, HIDE_MS = 800;

/** Which bar is in ('' none, 'top', 'bottom'), from where the mouse is. step() tells what is to happen after a pause: { bar, after } or null when nothing changes. */
export class EdgePeek {
  constructor() { this.bar = ''; this.next = null; }
  /** o: { y, height, onBar (the mouse is on the bar that is in, or on a menu of it), busy (a menu is open), pressed } */
  step({ y, height, onBar = false, busy = false, pressed = false }) {
    const edge = y <= EDGE ? 'top' : y >= height - 1 - EDGE ? 'bottom' : '';
    let want = this.bar;
    if (this.bar) { if (!onBar && !busy && edge !== this.bar) want = ''; } else if (edge && !pressed) want = edge;
    if (want === this.bar) { this.next = null; return { cancel: true }; }
    if (this.next === want) return null;          // the pause for it already runs
    this.next = want;
    return { bar: want, after: want ? DWELL_MS : HIDE_MS };
  }
  set(bar) { this.bar = bar; this.next = null; }
}

/**
 * @param {{root: HTMLElement, frame: {top: HTMLElement, bot: HTMLElement}, active: () => boolean, onChange?: (on:boolean)=>void, onTop?: ()=>void, doc?: Document}} o  active(): this layout has it (a computer); onTop: the bar at the top came in (a way out for the keys, keys-grab.js)
 */
export function followFullScreen({ root, frame, active, onChange = () => {}, onTop = () => {}, doc = document }) {
  const peek = new EdgePeek();
  let timer = 0;
  const show = (bar) => { peek.set(bar); root.classList.toggle('peek-top', bar === 'top'); root.classList.toggle('peek-bottom', bar === 'bottom'); };
  const on = () => root.classList.contains('only-picture');
  doc.addEventListener('fullscreenchange', () => {
    clearTimeout(timer); show('');
    root.classList.toggle('only-picture', doc.fullscreenElement === root && active());
    onChange(on());
  });
  root.addEventListener('pointermove', (e) => {
    if (!on() || e.pointerType === 'touch') return;
    const bars = [frame.top, frame.bot], inside = bars.some((b) => b.contains(e.target));
    const r = peek.step({ y: e.clientY, height: root.clientHeight, onBar: inside, busy: bars.some((b) => b.querySelector('[aria-expanded="true"]')), pressed: e.buttons !== 0 });
    if (!r) return;
    clearTimeout(timer);
    if (!r.cancel) timer = setTimeout(() => { show(r.bar); if (r.bar === 'top') onTop(); }, r.after);
  }, true);
}
