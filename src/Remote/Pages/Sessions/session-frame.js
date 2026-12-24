/* =====================================================================
 * The frame of a picture session, version 2 (docs/PLAN-SESSION-UI.md): a top band, the picture, a bottom band. Nothing lasting lies over the picture: what used to float over it (a note, the zoom percentage, a transfer, "reconnecting")
 * goes to the message line that sits in the top band. Only the box that asks for a login, the certificate question and the connect/disconnect box (when there is no picture) are in the stage, and the sheets and menus the person opened.
 * ===================================================================== */
import { el } from './session-core.js';
import { t } from './i18n.js';

/**
 * What the message line says, without a DOM (tests/frontend/session/session-frame.test.mjs). A short note goes away by itself; a message that lasts is held under a key and may have one button.
 * On a phone a message with a button keeps its own line (a short note stands beside it, never over it) and can be put away; put away it stays away until it is released or its button is another one.
 */
export function createMsgState() {
  const holds = new Map(), away = new Map();
  let flash = '';
  return {
    note(text) { flash = String(text || ''); },
    hold(key, text, button) { holds.set(key, { key, text, button }); },
    release(key) { away.delete(key); return holds.delete(key); },
    dismiss(key) { away.set(key, holds.get(key)?.button?.label); },
    /** The lines to show, in order: { text, key?, button? }. */
    lines(phone) {
      const held = [...holds.values()].filter((h) => !(away.has(h.key) && away.get(h.key) === h.button?.label));
      if (!phone) { const last = held.pop(); return flash ? [{ text: flash }] : last && last.text ? [last] : []; }
      const asks = held.filter((h) => h.button && h.text), plain = held.filter((h) => !h.button && h.text).pop();
      const short = flash ? { text: flash } : plain;
      return [...(short ? [short] : []), ...asks];
    },
  };
}

/** The message line: in the top band of a computer, directly above the key row of a phone (phone-bars.js). A short note goes away (say), or one that lasts while something lasts (hold/release, with an optional button). */
export function createMsgLine(phone = () => false) {
  const node = el('div', 'rs-msgline'); node.hidden = true; node.setAttribute('role', 'status');
  const state = createMsgState();
  let timer = 0;
  const render = () => {
    const lines = state.lines(phone());
    node.replaceChildren();
    node.hidden = !lines.length;
    for (const line of lines) {
      const row = phone() ? el('div', 'ph-line') : node;
      row.append(el('span', '', line.text));
      if (line.button) {
        const b = el('button', 'btn sm', line.button.label); b.type = 'button';
        b.addEventListener('pointerdown', (e) => e.preventDefault());          // the soft keyboard stays as it is
        b.addEventListener('click', () => { const run = line.button.run; if (phone()) { state.dismiss(line.key); render(); } run(); });
        row.append(b);
        if (phone()) {
          const x = el('button', 'btn sm ph-x', '\u00d7'); x.type = 'button'; x.setAttribute('aria-label', t('rs.js.close'));
          x.addEventListener('pointerdown', (e) => e.preventDefault());
          x.addEventListener('click', () => { state.dismiss(line.key); render(); });
          row.append(x);
        }
      }
      if (row !== node) node.append(row);
    }
  };
  return {
    node,
    say(text, ms = 3500) { state.note(text); clearTimeout(timer); timer = setTimeout(() => { state.note(''); render(); }, ms); render(); },
    hold(key, text, button) { state.hold(key, text, button); render(); },
    release(key) { if (state.release(key)) render(); },
    /** The layout changed: the same messages, drawn for the other one. */
    redraw: render,
  };
}

/**
 * The page of a session never zooms, only its picture does: a pinch that begins beside the picture, the pinch of a touchpad (a wheel with Ctrl) and the one of Safari.
 * touch-action alone is not enough for the last two.
 */
export function keepPageSize(win = window) {
  const stop = (e) => { if (e.cancelable) e.preventDefault(); };
  win.document.documentElement.style.touchAction = 'pan-x pan-y';
  win.addEventListener('wheel', (e) => { if (e.ctrlKey) stop(e); }, { passive: false, capture: true });
  win.addEventListener('touchmove', (e) => { if (e.touches.length > 1) stop(e); }, { passive: false, capture: true });
  for (const type of ['gesturestart', 'gesturechange']) win.addEventListener(type, stop, { passive: false, capture: true });
}

/** What the mouse (mouse.js) and the gestures (touch-ui.js) of the picture listen to on the stage; they prevent the browser's own answer to it. */
export const STAGE_INPUT = ['mousedown', 'mouseup', 'mousemove', 'wheel', 'touchstart', 'touchmove', 'touchend', 'touchcancel', 'contextmenu'];

/** The overlay lies in the stage: a tap on its fields and buttons is for them and never reaches the picture below, else no field takes the focus and on a phone no button answers. */
export function keepFromStage(overlay) {
  for (const type of STAGE_INPUT) overlay.addEventListener(type, (e) => e.stopPropagation(), { passive: true });
}

/**
 * Builds the page: root gets [top, main (the stage, and the side panel beside it), perf, bot, sheets]; the bars are filled by the caller. Returns the parts and the overlay helpers the login form and the certificate question use (frame.overlay).
 */
export function buildSessionFrame(root, { phone }) {
  const top = el('header', 'rs-top'), bot = el('footer', 'rs-bot');
  const stage = el('div', 'rs-stage'); stage.tabIndex = 0;
  const view = el('div', 'rs-view'), overlay = el('div', 'rs-overlay'); overlay.hidden = true; overlay.setAttribute('role', 'status');
  const sheets = el('div', 'rs-sheets'), perf = el('div', 'rs-perf'); perf.hidden = true;       // the performance line (statusbar.js), a thin row under the picture
  const main = el('div', 'rs-main'); main.append(stage);
  root.replaceChildren(top, main, perf, bot, sheets);
  const pill = el('div', 'rs-pill'); pill.hidden = true; pill.setAttribute('role', 'status');
  stage.append(view, pill, overlay);
  keepFromStage(overlay); keepFromStage(pill);
  document.documentElement.classList.add('rs-live');            // the page works with script: the first state without it is hidden (PAGE-01)
  const msg = createMsgLine(() => api.phone);
  let bands = new AbortController();      // what the bands of one layout listen to on the document (aborted by reset, so a layout switch leaves no handler behind)
  const api = {
    top, bot, main, stage, view, overlay, sheets, perf, msg, phone,
    /** The signal of the bands built now: pass it as `signal` to a listener on the document that belongs to them; reset aborts it. */
    get bandSignal() { return bands.signal; },
    /**
     * Empties the two bands for the other layout (a width change, a rotation): the stage with the picture or the terminal stays as it is, so the connection goes on.
     * The sheets the bands made are removed; a sheet made with { persist: true } (the checks of sound and clipboard) stays. The caller builds the new bands afterwards.
     */
    reset(nextPhone) {
      bands.abort(); bands = new AbortController();
      for (const s of [...(api.sheetList || [])]) { if (s.persist) continue; s.close(); s.node.remove(); }
      api.sheetList = (api.sheetList || []).filter((s) => s.persist);
      api.phone = nextPhone; layout(nextPhone);
      top.replaceChildren(); bot.replaceChildren(); bot.hidden = false;
      msg.redraw();
    },
    /** A message with buttons in the stage (only when there is no picture to show, or a question that needs an answer). */
    message(text, buttons = [], busy = false) {
      overlay.replaceChildren();
      overlay.hidden = false; overlay.classList.toggle('busy', busy);
      overlay.append(el('p', 'rs-msg', text));
      if (buttons.length) { const row = el('div', 'rs-actions'); for (const b of buttons) { const n = el('button', 'rs-btn' + (b.primary ? ' primary' : ''), b.label); n.type = 'button'; n.addEventListener('click', b.run); row.append(n); } overlay.append(row); }
    },
    /** A short word at the lower edge of the picture, gone again by itself (the page says when): the picture is being fitted. null takes it away. */
    pill(text, button) {
      pill.replaceChildren(); pill.hidden = !text; if (!text) return;
      pill.append(el('span', '', text));
      if (button) { const b = el('button', 'btn sm', button.label); b.type = 'button'; b.addEventListener('click', button.run); pill.append(b); }
    },
    hideMessage() { overlay.hidden = true; overlay.replaceChildren(); },
    /** The height of the bottom band, for the sheets that open above it. */
    syncBand() { root.style.setProperty('--bb', bot.offsetHeight + 'px'); },
  };
  function layout(isPhone) { top.className = 'rs-top ' + (isPhone ? 'phtop' : 'pcrow'); bot.className = 'rs-bot ' + (isPhone ? 'phbot' : 'pcbot'); }
  layout(phone);
  if (typeof ResizeObserver === 'function') new ResizeObserver(() => api.syncBand()).observe(bot);
  return api;
}

/** A sheet (a kit dialog, opened without a backdrop: nothing is locked, a tap outside closes it; opening one closes the others). `persist` keeps it when the bands are rebuilt for the other layout (frame.reset). Returns { open, close, isOpen, setBody, node }. */
export function createSheet(frame, { title = '', cls = '', onClose = () => {}, persist = false } = {}) {
  const d = el('dialog', 'sheet ' + cls); d.setAttribute('aria-label', title);
  const body = el('div', 'sheet-body');
  d.append(body); frame.sheets.append(d);
  const isOpen = () => d.hasAttribute('open');
  const close = () => { if (!isOpen()) return; d.removeAttribute('open'); onClose(); };
  const signal = persist ? undefined : frame.bandSignal;       // a persisting sheet lives as long as the page; the sheets of the bands end with them
  document.addEventListener('pointerdown', (e) => { if (isOpen() && !d.contains(e.target) && !(e.target.closest && e.target.closest('[data-sheet-toggle]'))) close(); }, { capture: true, signal });
  document.addEventListener('keydown', (e) => { if (isOpen() && e.key === 'Escape') { e.preventDefault(); close(); } }, { signal });
  const sheet = { node: d, body, isOpen, close, persist, open() { for (const x of frame.sheetList) if (x !== sheet) x.close(); d.setAttribute('open', ''); frame.syncBand(); }, setBody(...nodes) { body.replaceChildren(...nodes); } };
  (frame.sheetList ||= []).push(sheet);
  return sheet;
}
