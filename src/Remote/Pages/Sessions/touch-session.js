/* =====================================================================
 * Fingers on the picture of a session (phone, tablet): the gesture machine of touch-gestures.js decides, touch-ui.js shows ring and mark, this file does what the gesture says (click, drag, scroll, zoom of the
 * view). Moved from JulOS (app.js, wireTouch and runGesture); the mouse of a computer stays with mouse.js. Modes: tablet (swipe scrolls, tap clicks, hold drags, longer hold = right click, pinch zooms the
 * view), direct (the finger is the mouse) and pad (the finger moves the pointer like a touchpad). The settings are kept in this browser (docs/DECISIONS.md, 6).
 * ===================================================================== */
import { t } from './i18n.js';
import { mouseState } from './mouse.js';
import { padStep, keptPoint, panRest, rescaled } from './touch-pointer.js';
import { TouchGestures, TOUCH_DEFAULTS, normalizeTouch, scrollStep, WheelAccum, VIEW_ONE, clampView, zoomAbout, panView, toVm } from './touch-gestures.js';
import { viewTransform } from './fit.js';
import { pinchK, zoomPercent } from './sizegate.js';
import { TouchUi, bindSurface } from './touch-ui.js';
import { openTouchSettings } from './touch-settings.js';

const STORE = 'rs.touch.v1';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * The touch settings of this device. Until 22 Dec two fingers did not zoom, and any changed setting stored that old default with it: a device that still says "off" from then gets the zoom once
 * ("z" marks a store written since), and a person who switches it off after that keeps it off.
 */
export function loadTouch(storage = localStorage, phone = smallScreen()) {
  let o = null;
  try { o = JSON.parse(storage.getItem(STORE)); } catch { /* the defaults */ }
  if (o && !o.z && o.pinch === 'off') o = { ...o, pinch: TOUCH_DEFAULTS.pinch };
  // a phone starts as a touchpad: the finger moves the pointer (the owner, 23 Dec 2026). A device that kept the old default with some other setting gets it once ("p"); who then chooses another mode keeps it
  if (phone && (!o || (!o.p && o.mode === 'tablet'))) o = { ...o, mode: 'pad' };
  return normalizeTouch(o);
}

/** A phone, no tablet: its shorter side is under 600 px, whichever way it is held. */
export const smallScreen = (win = globalThis) => { try { return Math.min(win.screen.width, win.screen.height) < 600 && win.matchMedia('(pointer: coarse)').matches; } catch { return false; } };

export function saveTouch(cfg, storage = localStorage) {
  try { storage.setItem(STORE, JSON.stringify({ ...cfg, z: 1, p: 1 })); } catch { /* kept for this page only */ }
}

const VIEW_STEP = 1.25;       // one press of a zoom button on the picture itself

/**
 * @param {{getK: () => number, setK: (k:number) => void, resetK: () => void, stage: HTMLElement, view: HTMLElement, getClient: () => any, getDisplay: () => any, say: (text:string)=>void, onClicked?: ()=>void, onPointer?: (y:number)=>void, panBy?: (dy:number)=>number, onView?: () => void, storage?: Storage}} o
 */
export function attachTouch(o) {
  const storage = o.storage || localStorage;
  let cfg = loadTouch(storage), view = { ...VIEW_ONE }, base = { x: 0, y: 0 }, zoomFrom = null, told = { ...VIEW_ONE }, pinch = { k0: 0 }, pad = null, padIn = null, dragging = false, chain = Promise.resolve();
  const wheel = new WheelAccum(scrollStep(cfg.scrollSpeed));
  const g = new TouchGestures(cfg);
  try { g.setOptions({ reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches }); } catch { /* the default */ }
  const ui = new TouchUi(o.stage, () => cfg.vibrate);

  const elOf = () => { const d = o.getDisplay(); return d ? d.getElement() : null; };
  const send = (x, y, l = false, r = false) => { const c = o.getClient(); if (c && c.connected) c.sendMouseState(mouseState(x, y, l, false, r)); };
  const remoteXY = (cx, cy) => { const e = elOf(), d = o.getDisplay(); return e && d ? toVm(cx, cy, e.getBoundingClientRect(), d.getScale() || 1, view.z) : { x: 0, y: 0 }; };
  const padPoint = () => { const d = o.getDisplay(); if (!pad && d) pad = padStep(null, 0, 0, 1, d.getWidth(), d.getHeight()); return pad ? { ...pad } : { x: 0, y: 0 }; };
  const bounds = () => {
    const r = o.stage.getBoundingClientRect(), d = o.getDisplay(), s = d ? d.getScale() : 1;
    return { stage: { w: r.width, h: r.height }, content: { w: d ? d.getWidth() * s : 0, h: d ? d.getHeight() * s : 0 }, base };
  };
  function applyView() {
    if (view.z > 1) view = clampView(view, bounds());
    o.view.style.transform = viewTransform(base, view);
    g.setOptions({ zoomed: view.z > 1, viewZoomed: view.z > 1 });
    if (!zoomFrom && (view.z !== told.z || view.x !== told.x || view.y !== told.y)) { told = { ...view }; if (o.onView) o.onView(); }       // zoomed or moved; not while two fingers still zoom
  }
  function resetView() { view = { ...VIEW_ONE }; applyView(); }
  /** The touchpad's pointer stays in sight: the zoomed picture moves with it, and above an open keyboard the page moves the picture (o.onPointer). */
  function followPointer() {
    const d = o.getDisplay(); if (!d || !pad) return;
    const s = d.getScale(), r = o.stage.getBoundingClientRect(), edge = 40;
    if (view.z > 1) {
      const x = base.x + view.x + pad.x * s * view.z, y = base.y + view.y + pad.y * s * view.z;
      const dx = x < edge ? edge - x : x > r.width - edge ? r.width - edge - x : 0, dy = y < edge ? edge - y : y > r.height - edge ? r.height - edge - y : 0;
      if (dx || dy) { view = { ...view, x: view.x + dx, y: view.y + dy }; applyView(); }
    } else if (o.onPointer) o.onPointer(pad.y * s);
  }
  function setConfig(patch) {
    cfg = normalizeTouch({ ...cfg, ...patch });
    saveTouch(cfg, storage);
    g.setConfig(cfg); wheel.step = scrollStep(cfg.scrollSpeed);
    if (cfg.mode === 'direct' || cfg.pinch !== 'view') resetView();
  }

  async function exec(a) {
    const c = o.getClient(); if (!c || !c.connected) return;
    switch (a.type) {
      case 'hover': { const q = remoteXY(a.x, a.y); send(q.x, q.y); break; }
      case 'click': {
        const q = a.where === 'pointer' ? padPoint() : remoteXY(a.x, a.y), right = a.button === 'right';
        send(q.x, q.y); await sleep(10); send(q.x, q.y, !right, right); await sleep(35); send(q.x, q.y); if (o.onClicked) o.onClicked(); break;
      }
      case 'press': { const q = a.where === 'pointer' ? padPoint() : remoteXY(a.x, a.y); send(q.x, q.y); send(q.x, q.y, true); dragging = true; break; }
      case 'move':
        if (a.where === 'pointer') { const d = o.getDisplay(); padPoint(); pad = padStep(pad, a.dx, a.dy, d ? d.getScale() : 1, d ? d.getWidth() : 0, d ? d.getHeight() : 0); send(pad.x, pad.y, dragging); followPointer(); }
        else { const q = remoteXY(a.x, a.y); send(q.x, q.y, true); }
        break;
      case 'release': { const q = a.where === 'pointer' ? padPoint() : remoteXY(a.x, a.y); send(q.x, q.y); dragging = false; break; }
      case 'scroll': {
        const d = o.getDisplay();
        if (cfg.mode === 'tablet' && d) wheel.step = scrollStep(cfg.scrollSpeed, d.getScale() * view.z);
        // with the keyboard open the picture itself moves first, what is left scrolls the machine
        const rest = o.panBy && a.fdy ? o.panBy(a.fdy) : 1;
        const n = wheel.add(a.dx, a.dy * rest); if (!n.v && !n.h) break;
        const q = cfg.mode === 'pad' ? padPoint() : remoteXY(a.x, a.y);          // a touchpad scrolls what is under the pointer, wherever the fingers lie
        // one notch per message: the remote machine counts one notch for each, whatever the value (measured in JulOS)
        for (let i = 0; i < Math.min(Math.abs(n.v), 8); i++) c.sendMouseState(mouseState(q.x, q.y, false, false, false, false, false, false, false, n.v > 0 ? -120 : 120, 0));
        for (let i = 0; i < Math.min(Math.abs(n.h), 8); i++) c.sendMouseState(mouseState(q.x, q.y, false, false, false, false, false, false, false, 0, n.h > 0 ? 120 : -120));
        break;
      }
      case 'pinch':             // the size of the machine (k): the pinch asks for another resolution, the end of it sets it
        if (a.start || !pinch.k0) pinch.k0 = o.getK();
        pinch.newK = pinchK(pinch.k0, a.ratio);
        o.say(t('app.displayPct', { p: zoomPercent(pinch.newK) }));
        break;
      case 'pinchEnd': { const { k0, newK } = pinch; pinch = { k0: 0 }; if (k0 && newK && Math.abs(newK - k0) > 0.01) o.setK(newK); break; }
      case 'zoomReset': if (view.z > 1) resetView(); else o.resetK(); o.say(t('touch.zoomReset')); break;
      default: break;                           // log: not part of this move
    }
  }
  function viewGesture(a) {
    const r = o.stage.getBoundingClientRect(), b = bounds();
    if (a.type === 'zoom') {
      if (a.start || !zoomFrom) zoomFrom = { view: { ...view } };
      view = zoomAbout(zoomFrom.view, a.ratio, { x: a.from.x - r.left, y: a.from.y - r.top }, { x: a.x - r.left, y: a.y - r.top }, b);
    } else if (a.type === 'zoomEnd') { zoomFrom = null; if (view.z < 1.05) view = { ...VIEW_ONE }; }
    else {
      const was = view;
      view = panView(view, a.dx, a.dy, b);
      // the zoomed picture moves first; at its edge the same two fingers scroll the machine
      const rest = panRest(was, view, a.dx, a.dy), sign = cfg.scrollDir === 'natural' ? -1 : 1;
      if (rest.dx || rest.dy) chain = chain.then(() => exec({ type: 'scroll', dx: sign * rest.dx, dy: sign * rest.dy, x: a.x, y: a.y })).catch(() => {});
    }
    applyView();
  }
  const surface = bindSurface(o.stage, g, (acts) => {
    for (const a of acts) {
      ui.show(a);
      if (a.type === 'click' && a.how === 'tap' && o.onTap) o.onTap(a);       // before the queue: the keyboard must open inside the gesture that tapped
      if (a.type === 'zoom' || a.type === 'zoomEnd' || a.type === 'pan') { viewGesture(a); continue; }
      chain = chain.then(() => exec(a)).catch(() => {});       // in order: a click takes 45 ms and a drag must not start before it
    }
  });

  return {
    config: () => cfg,
    setConfig,
    openSettings: () => openTouchSettings({ get: () => cfg, set: setConfig }),
    /** The picture was fitted: the margins around it are the base of the view. */
    fitted(x, y) {
      base = { x, y };
      // the pointer stays where it is seen: a keyboard that opens or closes fits the picture again, and the next tap must click there and not in the middle; a machine that became smaller has it at its edge
      const d = o.getDisplay();
      if (d) { const now = { w: d.getWidth(), h: d.getHeight() }; pad = keptPoint(rescaled(pad, padIn, now), now.w, now.h); padIn = now; }
      applyView();
    },
    resetView,
    /** One step of the zoom buttons on the picture itself, about the middle of the stage; false when this touch mode has no zoom of the view. */
    stepView(dir) {
      if (cfg.mode === 'direct') return false;
      const r = o.stage.getBoundingClientRect(), mid = { x: r.width / 2, y: r.height / 2 };
      view = zoomAbout(view, dir === 'in' ? VIEW_STEP : 1 / VIEW_STEP, mid, mid, bounds()); applyView();
      return true;
    },
    /** How far below the top of the picture the touchpad's pointer stands, in pixels of the screen; null before it was moved. */
    pointerY: () => { const d = o.getDisplay(); return pad && d ? pad.y * d.getScale() : null; },
    /** The zoom of the view (1: none). */
    zoom: () => view.z,
    destroy() { surface.dispose(); ui.dispose(); },
  };
}
