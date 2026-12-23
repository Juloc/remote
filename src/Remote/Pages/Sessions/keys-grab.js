/* =====================================================================
 * All keys go to the machine while its session is in front (docs/KEYS.md, docs/DECISIONS.md 45): caught on the window before anything else sees them, and the browser's own answer (reload, search, print, back) stopped. What
 * the browser never hands out (Ctrl+W, T, N in a tab) cannot be stopped; closing the page by them is asked about, and a step back in the history is taken back while the session is open.
 * The ways out: Ctrl+Alt+Shift pressed and let go alone, and the right Ctrl alone (a choice, off at first): the keys are the browser's until the person presses into the picture. In full screen the bar at the top edge
 * (full-picture.js) has them only while the mouse is on it or a menu of it is open; back over the picture they are the machine's again without a press. The rules (WayOut, browserKey) have no page (tests/frontend/session/keys-grab.test.mjs).
 * ===================================================================== */

import { staleMods } from './pc-keys.js';

const STORE = 'rs.keys.out', TOLD = 'rs.keys.told', GUARD = 'rsGuard';

/** The ways out by key, kept on this device: { combo: Ctrl+Alt+Shift, right: the right Ctrl }. */
export function loadOuts(storage) {
  try { const v = JSON.parse(storage.getItem(STORE)); if (v && typeof v === 'object') return { combo: v.combo !== false, right: v.right === true }; } catch { /* the first time, or no storage */ }
  return { combo: true, right: false };
}
export function saveOuts(storage, outs) { try { storage.setItem(STORE, JSON.stringify({ combo: !!outs.combo, right: !!outs.right })); } catch { /* this page only */ } }

const CTRL = ['ControlLeft', 'ControlRight'], SHIFT = ['ShiftLeft', 'ShiftRight'], ALT = ['AltLeft', 'AltRight'];
const MODS = [...CTRL, ...SHIFT, ...ALT, 'MetaLeft', 'MetaRight'];
const altGraph = (e) => e.key === 'AltGraph' || !!(e.getModifierState && e.getModifierState('AltGraph'));

/** Notices a way out by key: the keys pressed alone, and one of them let go again. With any other key or a mouse button between, it is a combination for the machine (Ctrl+Alt+Shift+S, right Ctrl+C). */
export class WayOut {
  constructor(outs = { combo: true, right: false }) { this.outs = outs; this.held = new Set(); this.spoiled = false; }
  down(e) {
    for (const c of staleMods(this.held, e)) this.held.delete(c);          // a release that never came (another window took it)
    if (!this.held.size) this.spoiled = false;
    if (!MODS.includes(e.code) || altGraph(e)) this.spoiled = true;
    if (MODS.includes(e.code)) this.held.add(e.code);
  }
  /** 'combo' or 'right': this release is that way out; '' when it is none */
  up(e) {
    const has = (codes) => codes.some((c) => this.held.has(c)), n = this.held.size;
    const alone = !this.spoiled && this.held.has(e.code);
    const out = !alone ? '' : this.outs.combo && has(CTRL) && has(SHIFT) && has(ALT) && !this.held.has('MetaLeft') && !this.held.has('MetaRight') ? 'combo'
      : this.outs.right && n === 1 && e.code === 'ControlRight' ? 'right' : '';
    this.held.delete(e.code);
    if (this.held.size) this.spoiled = true;          // what is left of a combination is none of its own (Ctrl+Shift, then only Ctrl)
    else this.spoiled = false;
    return out;
  }
  spoil() { if (this.held.size) this.spoiled = true; }
  clear() { this.held.clear(); this.spoiled = false; }
  /** Can a held key have closed the page? Only one no page can stop: Alt (Alt+F4) anywhere, Ctrl or the Command key (Ctrl+W) in a tab; an app window and full screen hand Ctrl+W out, and it is stopped there. */
  closes(tab) { return [...this.held].some((c) => ALT.includes(c) || (tab && !SHIFT.includes(c))); }
}

/**
 * Has the browser an answer of its own to this key that a terminal is to be spared? Only then its default may be stopped there: characters come to a terminal by the default (dead keys, AltGr), and so do copy and paste.
 */
export function browserKey(e) {
  if (e.isComposing || altGraph(e)) return false;
  const key = String(e.key || ''), char = [...key].length === 1, low = key.toLowerCase();
  if (/^F\d{1,2}$/.test(key) || /^(Browser|Launch)/.test(key)) return true;
  if ((e.ctrlKey || e.metaKey) && ['c', 'v', 'x', 'insert'].includes(low)) return false;
  if (e.metaKey) return false;
  if (e.ctrlKey) return !MODS.includes(e.code) && !(e.altKey && char);
  if (e.altKey) return !char && !MODS.includes(e.code);
  return false;
}

/**
 * @param {object} o
 *   win, picture (the stage), mine(target): this target's keys are the machine's; live(): a session is open; closes(): Escape belongs to an open menu now
 *   first(e): keys of the page itself, before all (the tabs), true when it was one; sync(e): modifiers the event says are up are let go; down(e), up(e): the key goes to the machine (they stop the default themselves); focus(): the picture takes the keys; blur(): it lets go
 *   release(): every key pressed on the machine is let go; changed(on): the session has the keys, or not any more; say(text, ms); texts { first, left, edge, back }; storage; tab(): the page is in a tab of the browser, not in an app window or full screen; computer(): a computer, not a phone: the history is guarded and the first line is shown
 */
export function createKeyGrab(o) {
  const { win } = o, doc = win.document, way = new WayOut(loadOuts(o.storage));
  let left = false, onBar = false, was = null, armed = false;
  const has = () => o.live() && !left && !onBar;
  const tell = () => { const on = has(); if (on !== was) { was = on; o.changed(on); } };
  const bare = (target) => !target || target === doc || target === doc.body || target === doc.documentElement;
  const drop = () => { way.clear(); o.release(); };

  /** A line that is said once per way out on this device. */
  function once(way, text, ms) {
    try { if (o.storage.getItem(TOLD + way)) return; o.storage.setItem(TOLD + way, '1'); } catch { return; }
    o.say(text, ms);
  }
  function leave(name) { if (left || !o.live()) return; left = true; drop(); o.blur(); tell(); once('.' + name, o.texts.left, 5000); }
  /** The mouse is on the bar of full screen (or a menu of it is open), or it is back over the picture. */
  function bar(on) {
    if (onBar === !!on) return;
    if (on) { if (has()) { drop(); o.blur(); once('.edge', o.texts.edge, 5000); } onBar = true; tell(); return; }
    onBar = false; tell();
    if (has() && bare(doc.activeElement)) o.focus();          // a field of the page the person went into keeps its focus
  }
  /** The person pressed into the picture (or came to this tab): the keys are the machine's again. */
  function take() { left = onBar = false; tell(); hint(); }
  function hint() {
    if (has() && o.computer()) once('', o.texts.first, 6000);
  }

  const on = (type, fn, opts = true) => win.addEventListener(type, fn, opts);
  on('keydown', (e) => {
    if (o.first && o.first(e)) return;
    if (left && e.key === 'Enter' && e.target === o.picture) { e.preventDefault(); take(); o.focus(); return; }          // the way back in without a mouse
    if (!has() || !(o.mine(e.target) || bare(e.target))) return;
    if (e.key === 'Escape' && o.closes && o.closes()) return;
    if (o.sync) o.sync(e);
    way.down(e); arm(); hint();
    o.down(e);
    if (bare(e.target)) o.focus();          // what had the focus is gone (a closed menu): the next key finds the picture
  });
  on('keyup', (e) => {
    if (!has()) return;
    const out = way.up(e);
    o.up(e);
    if (out) leave(out);
  });
  on('blur', () => { if (o.live()) drop(); });
  // in a frame the keys come only when the frame has the focus, and a press on a menu that prevents its default does not give it
  on('pointerdown', (e) => { if (o.live() && !doc.hasFocus()) win.focus(); way.spoil(); if (o.mine(e.target) || (o.picture.contains(e.target) && !o.overlay?.contains(e.target))) { if (o.live()) { take(); arm(); } } });
  if (o.sync) for (const type of ['pointerdown', 'pointermove']) on(type, (e) => { if (has() && e.pointerType === 'mouse') o.sync(e); });
  // a menu or a box that closes gives the focus back to the terminal: then the keys are the machine's again (the stage itself, reached with Tab, waits for Enter)
  on('focusin', (e) => { if (left && o.live() && e.target !== o.picture && o.mine(e.target)) take(); });
  // back and forward of the mouse: the browser steps through the history on the release (mouseup), so that one is stopped wherever the mouse is; pointerdown is left alone, stopping it would swallow the release
  for (const type of ['mousedown', 'mouseup', 'auxclick']) on(type, (e) => { if (e.button >= 3 && o.live()) e.preventDefault(); });
  // Ctrl+W of a tab reaches no page: the browser asks before it closes, but only when a key closes it that cannot be stopped, never when the person clicks the cross
  on('beforeunload', (e) => { if (has() && way.closes(o.tab())) { e.preventDefault(); e.returnValue = ''; } }, false);

  /* one step of the history lies on top of the page while the session is open; made at a press of the person, a browser skips others */
  const marked = () => !!(win.history.state && win.history.state[GUARD]);
  function arm() {
    if (armed || !o.computer() || (win.navigator.userActivation && !win.navigator.userActivation.isActive)) return;
    armed = true;
    if (!marked()) win.history.pushState({ ...win.history.state, [GUARD]: 1 }, '');
  }
  on('popstate', () => {
    if (!armed || marked()) return;
    if (o.live()) { win.history.forward(); o.say(o.texts.back, 4000); } else { armed = false; win.history.back(); }
  }, false);

  return {
    leave, take, bar,
    /** The keys are the browser's now, by a way out or because the mouse is on the bar. */
    get away() { return left || onBar; },
    /** The session came up or went down. */
    refresh() { if (!o.live()) way.clear(); tell(); },
    outs: () => ({ ...way.outs }),
    setOut(name, value) { way.outs = { ...way.outs, [name]: !!value }; saveOuts(o.storage, way.outs); },
  };
}

/** Is this page in a tab of the browser? The window of an installed app and full screen are none (the tab strip is what keeps Ctrl+W). */
export const inTab = (win = window) => !win.document.fullscreenElement && win.matchMedia('(display-mode: browser)').matches;

/** The two switches of the Keys menu (the Keys menu shows them, bar-handlers.js). */
export const outRows = (grab, t) => [['combo', 'rs.js.out_combo'], ['right', 'rs.js.out_right']]
  .map(([name, key]) => ({ id: name, kind: 'switch', label: t(key), on: () => grab.outs()[name], toggle: () => grab.setOut(name, !grab.outs()[name]) }));
