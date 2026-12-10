/* =====================================================================
 * The vault on the phone (decision 12): one row of small pills (32 px) that lies OVER the picture, directly on the soft keyboard (or, with no keyboard, on the lower edge of the picture), so the picture
 * never shrinks or moves. A pill is the key icon and the name of an entry that fits this connection (the remembered one first); at the end a search pill, and a small chevron folds the row away (the
 * button "Tresor" brings it back). A tap types the password (and copies the 2FA code), a long press (about 500 ms, a light buzz) opens the menu of the entry. Locked: one pill "Tresor entsperren".
 * This module is only the row: what a tap, a long press, the search pill and the unlock pill DO is given by vault-ui.js (`actions`), which also draws the sheets and the menu.
 * The pills never take the focus (pointerdown is cancelled), so the soft keyboard stays up while one is tapped. Every text is set with textContent, every text comes from #vt-texts (SEC-05, I18N-01).
 * ===================================================================== */
import { vt } from './vault-i18n.js';
import { icon, el } from './vault-icons.js';
import { stripBottom } from './vault-phone-logic.js';

export const LONG_PRESS_MS = 500;
const MOVE_PX = 10;
const CAPTION_MS = 6000;
const FOLD_KEY = 'remote.vault.strip';       // sessionStorage: "off" = the person folded the row away in this tab
const HINT_KEY = 'remote.vault.hint';        // localStorage: the one-time hint under the first pills was shown

/** A light buzz where the browser knows it (only after a touch, which a long press is). */
function buzz(ms) { try { navigator.vibrate?.(ms); } catch { /* none */ } }

/**
 * @param {{root: HTMLElement, stage: HTMLElement, session: any, hits: () => {item: any, remembered?: boolean}[], host: string,
 *   mode: 'always'|'prompt', actions: {tap: (item: any) => void, menu: (item: any, rect: DOMRect) => void, unlock: () => void, search: () => void}, deps?: object}} o
 */
export function mountStrip({ root, stage, session: s, hits, host, mode, actions, deps = {} }) {
  const tab = deps.sessionStorage ?? globalThis.sessionStorage;
  const local = deps.localStorage ?? globalThis.localStorage;
  const get = (st, k) => { try { return st?.getItem(k); } catch { return null; } };
  const set = (st, k, v) => { try { st?.setItem(k, v); } catch { /* the choice stays for this page only */ } };
  let shown = mode === 'always' && get(tab, FOLD_KEY) !== 'off';
  let suspended = false, capTimer = 0, frame = 0, longFired = false;

  const strip = el('div', 'vt-strip'); strip.hidden = true;
  strip.setAttribute('role', 'toolbar'); strip.setAttribute('aria-label', vt('button'));
  const pills = el('div', 'vt-pills');
  const tail = el('div', 'vt-strip-tail');
  const cap = el('div', 'vt-cap'); cap.hidden = true; cap.setAttribute('role', 'status');
  strip.append(cap, pills, tail);
  root.append(strip);

  // a pill never takes the focus from the remote keyboard
  const noFocus = (b) => { b.addEventListener('pointerdown', (e) => e.preventDefault()); b.addEventListener('mousedown', (e) => e.preventDefault()); return b; };
  const pill = (cls, label, iconName) => {
    const b = noFocus(el('button', 'vt-pill ' + cls)); b.type = 'button';
    if (iconName) b.append(icon(iconName));
    if (label) b.append(el('span', 'vt-pill-name', label));
    return b;
  };

  function entryPill({ item, remembered }) {
    const b = pill('vt-pill-item' + (remembered ? ' on' : ''), item.name, 'key');
    b.title = item.name;
    let timer = 0, x0 = 0, y0 = 0;
    const cancel = () => { clearTimeout(timer); timer = 0; };
    const openMenu = () => { longFired = true; buzz(15); actions.menu(item, b.getBoundingClientRect()); };
    b.addEventListener('pointerdown', (e) => {
      if (e.button > 0) return;
      longFired = false; x0 = e.clientX; y0 = e.clientY; cancel();
      timer = setTimeout(() => { timer = 0; openMenu(); }, LONG_PRESS_MS);
    });
    b.addEventListener('pointermove', (e) => { if (timer && Math.hypot(e.clientX - x0, e.clientY - y0) > MOVE_PX) cancel(); });
    for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(ev, cancel);
    b.addEventListener('contextmenu', (e) => { e.preventDefault(); if (!longFired) { cancel(); openMenu(); } });   // the context-menu key, and a long press that the browser reports itself
    b.addEventListener('click', () => { if (longFired) { longFired = false; return; } actions.tap(item); });
    return b;
  }

  let sig = '';
  const signature = () => (s.unlocked ? 'u:' + hits().map((h) => h.item.id + (h.remembered ? '*' : '')).join(',') : 'l');
  function render() {
    sig = signature();
    pills.replaceChildren(); tail.replaceChildren();
    if (!s.unlocked) {
      const u = pill('vt-pill-item on', vt('unlock_title'), 'key');
      u.addEventListener('click', () => actions.unlock());
      pills.append(u);
    } else {
      const list = hits();
      for (const h of list) pills.append(entryPill(h));
      if (!list.length) pills.append(el('span', 'vt-pill-none', vt('p_none', { host })));
      const q = pill('vt-pill-icon', '', 'search'); q.title = vt('search'); q.setAttribute('aria-label', vt('search'));
      q.addEventListener('click', () => actions.search());
      tail.append(q);
    }
    const f = pill('vt-pill-icon vt-fold', '', 'chevron-down'); f.title = vt('p_fold'); f.setAttribute('aria-label', vt('p_fold'));
    f.addEventListener('click', () => { hide(true); });
    tail.append(f);
    pills.scrollLeft = 0;
    paint();
  }

  // ---------- where it sits ----------
  function place() {
    frame = 0;
    if (strip.hidden) return;
    const vv = globalThis.visualViewport;
    const r = stage.getBoundingClientRect();
    const { bottom } = stripBottom({ layoutHeight: document.documentElement.clientHeight, vv: vv ? { height: vv.height, offsetTop: vv.offsetTop } : null, stageBottom: r.bottom });
    strip.style.bottom = bottom + 'px';
  }
  const schedule = () => { if (!frame) frame = requestAnimationFrame(place); };
  const vv = globalThis.visualViewport;
  vv?.addEventListener('resize', schedule); vv?.addEventListener('scroll', schedule);
  addEventListener('resize', schedule); addEventListener('scroll', schedule, true);
  if (typeof ResizeObserver === 'function') new ResizeObserver(schedule).observe(stage);

  // ---------- shown, folded, put aside while a sheet is open ----------
  function paint() {
    strip.hidden = !shown || suspended;
    if (!strip.hidden) place();
    else { cap.hidden = true; clearTimeout(capTimer); }
    root.classList.toggle('vt-strip-on', !strip.hidden);
  }
  function show() { shown = true; if (mode === 'always') set(tab, FOLD_KEY, 'on'); render(); maybeHint(); }
  function hide(byPerson = false) { shown = false; if (byPerson && mode === 'always') set(tab, FOLD_KEY, 'off'); paint(); }
  function toggle() { if (shown) hide(true); else show(); }
  function suspend(on) { suspended = on; paint(); }

  function caption(text) {
    cap.textContent = text; cap.hidden = false;
    clearTimeout(capTimer); capTimer = setTimeout(() => { cap.hidden = true; }, CAPTION_MS);
  }
  /** The first time pills show for a person: how they are used. */
  function maybeHint() {
    if (!s.unlocked || get(local, HINT_KEY) === 'seen' || !hits().length) return;
    set(local, HINT_KEY, 'seen');
    caption(vt('p_hint'));
  }
  /** The terminal saw a password question: the row comes up (even if it was folded), with a word that says why. */
  function prompt() { shown = true; render(); caption(vt('p_prompt')); }

  render();
  return { show, hide: () => hide(false), toggle, shown: () => shown && !suspended, refresh: () => { if (shown && signature() !== sig) { render(); maybeHint(); } }, suspend, prompt, place, element: strip, caption };
}
