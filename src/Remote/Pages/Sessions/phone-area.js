/* =====================================================================
 * The part of the page a phone still shows while its keyboard is open (JulOS 0.37, app.js applyViewport). Chrome on Android makes the page smaller by itself when the viewport asks for it
 * (interactive-widget=resizes-content); an iPhone never does, there the visible area (visualViewport) says how much is left. Stopgap until the base's page head has it (CODE-07): asked for in the base.
 * ===================================================================== */
export const KEYBOARD_MIN = 140;       // less than this is the address bar, not a keyboard
const WANT = 'interactive-widget=resizes-content';

/** Whether a keyboard is open, from the visible height alone; it learns the full height, and starts again when the device is turned. */
export class KeyboardWatch {
  constructor() { this.w = 0; this.full = 0; this.open = false; }
  /** Returns true when the keyboard opened or closed. */
  measure(w, h) {
    if (Math.abs(w - this.w) > 40) { this.w = w; this.full = h; }
    this.full = Math.max(this.full, h);
    const open = h < this.full - KEYBOARD_MIN, changed = open !== this.open;
    this.open = open;
    return changed;
  }
}

/** The viewport line of the page with the wish added, once. */
export const viewportContent = (content) => (/interactive-widget/.test(content || '') ? content : [content, WANT].filter(Boolean).join(', '));

/**
 * Keeps root as tall as what is visible and tells when the keyboard opens or closes. In a frame (the JulOS desk) the page around it does the shrinking.
 * @param {{root: HTMLElement, onKeyboard: (open:boolean)=>void, win?: Window}} o
 */
export function followVisibleArea({ root, onKeyboard, win = window }) {
  const meta = win.document.querySelector('meta[name=viewport]'), vv = win.visualViewport, watch = new KeyboardWatch();
  if (meta) meta.setAttribute('content', viewportContent(meta.getAttribute('content')));
  let frame = 0;
  const apply = () => {
    frame = 0;
    const zoomed = !!vv && vv.scale > 1.01;          // the page itself is zoomed: nothing to follow
    const h = vv && !zoomed ? vv.height : win.innerHeight, w = vv && !zoomed ? vv.width : win.innerWidth;
    const covered = !zoomed && !!vv && win.innerHeight - vv.height > KEYBOARD_MIN;      // the keyboard lies over the page (iPhone)
    root.style.height = covered ? Math.round(vv.height) + 'px' : '';
    root.style.top = covered ? Math.round(vv.offsetTop) + 'px' : '';
    root.style.bottom = covered ? 'auto' : '';
    if (watch.measure(w, h)) onKeyboard(watch.open);
  };
  const soon = () => { if (!frame) frame = win.requestAnimationFrame(apply); };
  if (vv) { vv.addEventListener('resize', soon); vv.addEventListener('scroll', soon); }
  win.addEventListener('resize', soon);
  apply();
  return { open: () => watch.open };
}
