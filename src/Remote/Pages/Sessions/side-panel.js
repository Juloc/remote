/* =====================================================================
 * The one place for the clipboard, the files and the vault in both session pages (docs/DECISIONS.md 38): a panel at the right of the picture or terminal on a computer (340 px, 660 px wide on request), a sheet from
 * below on a phone. One panel at a time; which one was open is remembered on this device (computer only). Below 900 px of page width the panel lies over the picture instead of beside it.
 * createPanelState is the logic without a DOM (tests/frontend/session/side-panel.test.mjs); createSidePanel draws it. Texts only as textContent (SEC-05).
 * ===================================================================== */
import { el } from './session-core.js';
import { icon } from './sicons.js';
import { t } from './i18n.js';
import { keepFromStage } from './session-frame.js';
import { place as placeUnder } from './pc-pop.js';

export const PANEL_KEY = 'rs.panel';
export const NARROW_PX = 900;
const PULL_PX = 48;

/** Where the panel stands: 'sheet' (a phone) or 'menu' (a computer: it opens under its word of the bar, like a menu). */
export const panelPlace = ({ phone }) => (phone ? 'sheet' : 'menu');

/**
 * Which panel is open. hooks of a panel: onOpen({restore}), onClose(), canClose() (false: it stays, e.g. a form with changes).
 * @param {{storage?: Storage, phone: () => boolean, paint?: () => void}} o
 */
export function createPanelState({ storage, phone, paint = () => {} }) {
  const hooks = new Map();
  let current = null, wide = false;
  const store = () => storage ?? globalThis.localStorage;
  const remember = () => {
    if (phone()) return;          // a phone never opens anything by itself, and does not change what the computer remembers
    try { if (current) store().setItem(PANEL_KEY, current); else store().removeItem(PANEL_KEY); } catch { /* this page only */ }
  };
  const mayLeave = () => !current || hooks.get(current).canClose?.() !== false;
  function leave() {
    const id = current;
    current = null; wide = false;
    hooks.get(id).onClose?.();
  }
  const state = {
    add(id) { hooks.set(id, {}); },
    hooks(id, more) { Object.assign(hooks.get(id), more); },
    current: () => current,
    wide: () => wide,
    /** Two file lists need more room; it ends when the panel closes or changes. */
    setWide(on) { if (!current || wide === !!on) return; wide = !!on; paint(); },
    open(id, opts = {}) {
      if (!hooks.has(id)) return false;
      if (current === id) return true;
      if (!mayLeave()) return false;
      if (current) leave();
      current = id;
      paint(); remember();
      hooks.get(id).onOpen?.(opts);
      return true;
    },
    close() {
      if (!current) return true;
      if (!mayLeave()) return false;
      leave();
      paint(); remember();
      return true;
    },
    toggle(id) { return current === id ? state.close() : state.open(id); },
    /** Opens what was open last time on this computer; nothing on a phone. */
    restore() {
      if (phone() || current) return;
      let id = null;
      try { id = store().getItem(PANEL_KEY); } catch { /* none */ }
      if (id && hooks.has(id)) state.open(id, { restore: true });
    },
  };
  return state;
}

/**
 * @param {{root: HTMLElement, frame: object, phone: () => boolean, onLeave: () => void, storage?: Storage}} o
 * frame: buildSessionFrame() (its `main` holds the picture); onLeave: the keyboard goes back to the machine (a computer only).
 */
export function createSidePanel({ root, frame, phone, onLeave, storage }) {
  const node = el('aside', 'rs-panel'); node.hidden = true; node.tabIndex = -1;
  const scrim = el('div', 'sp-scrim'); scrim.hidden = true;
  const grab = el('div', 'sp-grab'); grab.append(el('span'));
  const head = el('div', 'sp-head'), title = el('h2', 'sp-title');
  const x = el('button', 'btn ghost icon-only sp-x'); x.type = 'button'; x.setAttribute('aria-label', t('rs.js.close')); x.append(icon('x'));
  const extras = el('div', 'sp-actions');                          // what a panel adds to the head (its own buttons), shown with that panel only
  head.append(title, extras, x);
  const body = el('div', 'sp-body');
  node.append(grab, head, body);
  frame.main.append(node);
  root.append(scrim);
  keepFromStage(node);          // over the picture (a narrow page) a tap in the panel is for the panel

  const slots = new Map(), actions = new Map(), titles = new Map(), buttons = new Map(), badges = new Map(), anchors = new Map(), anchorNodes = new Map();
  const state = createPanelState({ storage, phone, paint });
  const hasFocus = () => node.contains(document.activeElement) || [...slots.values()].some((s) => s.contains(document.activeElement));
  let dock = null;          // the sheet of a phone shows the panel inside itself (phone-bars.js): { show(id, slot, actions), hide() }
  /** The keyboard goes back to the machine; on a phone that would open the soft keyboard, so there it only leaves the panel. */
  const toMachine = () => { if (!phone()) onLeave(); else document.activeElement?.blur?.(); };
  function close() {
    const had = hasFocus();
    if (!state.close()) return false;
    if (had) toMachine();
    return true;
  }

  function paintButtons() {
    // the word of the bar whose menu is this panel says whether it is open (the vault opens under "Connection", which keeps its own state)
    for (const [id, b] of anchorNodes) if (id !== 'vault') b.setAttribute('aria-expanded', String(state.current() === id));
    for (const [id, b] of buttons) {
      const on = state.current() === id;
      b.setAttribute('aria-pressed', String(on)); b.setAttribute('aria-expanded', String(on));
      const n = badges.get(id) || 0;
      let badge = b.querySelector('.sp-badge');
      if (!n) badge?.remove();
      else { if (!badge) { badge = el('span', 'sp-badge'); b.append(badge); } badge.textContent = String(n); }
    }
  }
  function paint() {
    const id = state.current(), place = panelPlace({ phone: phone(), width: globalThis.innerWidth });
    if (dock && place === 'sheet') {
      node.hidden = scrim.hidden = true;
      for (const [key, slot] of slots) slot.hidden = key !== id;
      for (const [key, box] of actions) box.hidden = key !== id;
      if (id) dock.show(id, slots.get(id), actions.get(id)); else dock.hide();
      paintButtons();
      return;
    }
    for (const [key, slot] of slots) { if (slot.parentElement !== body) body.append(slot); if (actions.get(key).parentElement !== extras) extras.append(actions.get(key)); }
    node.hidden = !id;
    scrim.hidden = !id || place !== 'sheet';
    node.classList.toggle('sp-sheet', place === 'sheet');
    node.classList.toggle('sp-menu', place === 'menu');
    const home = place === 'menu' ? root : frame.main;          // as a menu it lies over the whole session, not inside the picture's box
    if (node.parentElement !== home) home.append(node);
    node.classList.toggle('sp-wide', state.wide());
    for (const [key, slot] of slots) slot.hidden = key !== id;
    for (const [key, box] of actions) box.hidden = key !== id;
    if (id) { title.textContent = titles.get(id); node.setAttribute('aria-label', titles.get(id)); }
    if (id && place === 'sheet') for (const s of frame.sheetList || []) s.close();
    fitKeyboard();
    paintButtons();
    if (id && place === 'menu') { const box = anchors.get(id); if (box) placeUnder(node, box()); else { node.style.left = ''; node.style.top = ''; node.style.maxHeight = ''; } }
    else { node.style.left = ''; node.style.top = ''; if (place !== 'sheet') node.style.maxHeight = ''; }
  }
  /** A sheet of the phone stands on the soft keyboard when that covers more than the key band does. */
  function fitKeyboard() {
    const vv = globalThis.visualViewport, sheet = node.classList.contains('sp-sheet') && !node.hidden;
    const covered = sheet && vv ? Math.max(0, Math.round(document.documentElement.clientHeight - vv.offsetTop - vv.height)) : 0;
    const lifted = covered > frame.bot.offsetHeight;
    node.style.bottom = lifted ? covered + 'px' : '';
    node.style.maxHeight = lifted ? Math.round(vv.height * 0.92) + 'px' : '';
  }

  x.addEventListener('click', close);
  scrim.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); close(); });
  // a pull down on the handle or the head of a sheet closes it
  let y0 = null;
  for (const h of [grab, head]) {
    h.addEventListener('pointerdown', (e) => { if (phone() && !e.target.closest?.('button')) { y0 = e.clientY; h.setPointerCapture?.(e.pointerId); } });
    h.addEventListener('pointermove', (e) => { if (y0 !== null && e.clientY - y0 > PULL_PX) { y0 = null; close(); } });
    for (const ev of ['pointerup', 'pointercancel']) h.addEventListener(ev, () => { y0 = null; });
  }
  // on a phone Escape belongs to the machine unless the focus is in the panel; on a computer the panel is a menu like the others and takes the key first
  node.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); e.stopPropagation(); close(); } });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && state.current() && !phone() && !document.querySelector('dialog[open]')) { e.preventDefault(); e.stopPropagation(); close(); } }, { capture: true });
  addEventListener('resize', paint);
  // a menu closes by a press outside it (the words of the bar keep it: they toggle it themselves) and by Escape
  document.addEventListener('pointerdown', (e) => { if (state.current() && !phone() && !node.contains(e.target) && !e.target.closest?.('dialog, .xst, .rs-top') && ![...anchorNodes.values()].some((b) => b.contains(e.target))) close(); }, { capture: true });
  globalThis.visualViewport?.addEventListener('resize', fitKeyboard);
  globalThis.visualViewport?.addEventListener('scroll', fitKeyboard);

  return {
    node, close, hasFocus,
    current: state.current,
    slot: (id) => slots.get(id),
    /** The phone's sheet takes the panels in; null gives them back. */
    setDock(next) { dock = next; paint(); },
    setWide: state.setWide,
    restore: state.restore,
    open: (id) => state.open(id),
    toggle: (id) => (state.current() === id ? close() : state.open(id)),
    /** A button of a bar belongs to a panel: it toggles it and shows whether it is open. The bands of another layout bind theirs again. */
    bind(id, button) {
      buttons.set(id, button);
      button.addEventListener('click', () => this.toggle(id));
      paintButtons();
    },
    /** Where the panel of a computer stands: box() gives the place of its word, button is the word. */
    anchor(id, box, button) { anchors.set(id, box); if (button) anchorNodes.set(id, button); },
    /** The layout changed (a phone's or a computer's): what is open stays open. */
    layout: paint,
    /** A panel and the handle its content uses (the same shape as a sheet of session-frame.js). */
    add(id, { title: name }) {
      const slot = el('div', 'sp-slot sp-' + id); slot.hidden = true;
      body.append(slot); slots.set(id, slot); titles.set(id, name);
      const acts = el('div', 'sp-acts'); acts.hidden = true;
      extras.append(acts); actions.set(id, acts);
      state.add(id);
      const isOpen = () => state.current() === id;
      return {
        body: slot, isOpen,
        hasFocus: () => slot.contains(document.activeElement),
        hooks: (more) => state.hooks(id, more),
        setBody: (...nodes) => slot.replaceChildren(...nodes),
        /** Buttons of this panel in the head, before the cross; none: the head is bare again. */
        setActions: (...nodes) => acts.replaceChildren(...nodes),
        setBadge: (n) => { badges.set(id, n); paintButtons(); },
        open: () => state.open(id),
        close: () => (isOpen() ? close() : true),
        /** What was asked for goes to the machine now: a sheet of the phone goes away, a panel beside the picture stays and gives the keyboard back. */
        done: () => { if (phone()) close(); else if (hasFocus()) onLeave(); },
      };
    },
  };
}
