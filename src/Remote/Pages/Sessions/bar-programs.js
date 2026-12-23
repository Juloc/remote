/* =====================================================================
 * The programs of the machine in the taskbar of a computer (docs/GAPS-0.37.md row 24, moved from JulOS 0.37 desktop-remote-apps.js): a button per program,
 * the list of its windows (after a short rest of the mouse, or a click), a menu (right click, the menu key), the middle button, and the pinned ones in an order
 * the person drags. The buttons stay when the windows are asked again (focus and hover stay); what it decides is in bar-logic.js. A list opened by the mouse
 * goes when the mouse leaves it, so it never stays over the picture; one opened by the keys goes when the focus leaves it or with Escape.
 * Everything the machine reports is textContent or the src of an image (SEC-05).
 * ===================================================================== */
import { el } from './session-core.js';
import { icon } from './sicons.js';
import { clickAction } from './remote-apps.js';
import { programButton } from './program-button.js';
import { labelOf, stateOf, frontWindow, middleAction, menuFor, dropIndex, MAX_BAR_PINS } from './bar-logic.js';

const HOVER_MS = 300, LEAVE_MS = 250, DRAG_PX = 6, MAX_ROWS = 30;

/**
 * @param {object} o  { t, host (the .taskbar), tail (nodes that stay after the programs), pop (createPopups), menuItem (it, close) => node,
 *                      taskbar: { click(g), activate(w), close(w), minimise(w), closeAll(ws), minimiseAll(ws), launch(appId), togglePin(appId), movePin(appId, to) } }
 */
export function createProgramBar({ t, host, tail, pop, menuItem, taskbar }) {
  const items = new Map();      // key -> { g, wrap, b, sig }
  let groups = [], open = null, hoverTimer = 0, leaveTimer = 0, drag = null, pending = null, swallow = false, filling = false;
  host.append(...tail);

  const pinned = () => groups.filter((g) => g.pinned);
  const tipShown = (key, on) => { const tip = items.get(key)?.wrap.querySelector('.tip'); if (tip) tip.hidden = !on; };
  const front = (g) => { const w = frontWindow(g); if (w) taskbar.activate(w); };

  /* ---------- the list and the menu over a button ---------- */
  /** The open one, or null; one that something else closed (a tap outside, another menu) is cleared away. */
  const node = () => { if (open && !pop.has(open.node)) { open.node.remove(); tipShown(open.key, true); open = null; } return open; };
  function close(refocus = false) {
    clearTimeout(hoverTimer); clearTimeout(leaveTimer);
    const o = open; open = null;
    if (!o) return;
    if (pop.has(o.node)) pop.close();
    o.node.remove();
    const x = items.get(o.key);
    tipShown(o.key, true);
    if (x && refocus) x.b.focus();
  }

  /** kind 'list' | 'menu' | 'ask' (the question before all windows close); how 'hover' | 'click' | 'key'. */
  function show(key, kind, how) {
    const x = items.get(key);
    if (!x) return;
    close();
    const box = el('div', 'menu tbpop'); box.setAttribute('role', 'menu');
    box.setAttribute('aria-label', kind === 'list' ? t('rs.js.bar_list', { name: x.g.name }) : String(x.g.name));
    box.addEventListener('keydown', onKey);
    open = { key, kind, how, node: box, sig: '' };
    fill(x.g);
    tipShown(key, false); x.wrap.append(box); pop.show(box, x.b);
    if (how === 'key') box.querySelector('button:not(:disabled)')?.focus();
  }

  const row = (it) => menuItem(it, () => close(open?.how === 'key'));          // by the keys: the focus goes back to the button
  function windowRow(g, w) {
    const title = String(w.title || g.name).slice(0, 80), here = w.active && !w.minimized;
    const line = el('div', 'winrow');
    const go = row({ checked: here, label: title, trail: w.minimized ? t('rs.js.win_min') : undefined, run: () => taskbar.activate(w) });
    go.title = title;
    go.setAttribute('role', 'menuitemradio'); go.setAttribute('aria-checked', String(here));          // the front window gets the menu's tick
    const x = el('button', 'btn ghost icon-only'); x.type = 'button'; x.setAttribute('role', 'menuitem');
    x.setAttribute('aria-label', t('rs.js.bar_close_one', { title })); x.title = t('rs.js.wb_close'); x.append(icon('x'));
    x.addEventListener('pointerdown', (e) => e.preventDefault());
    x.addEventListener('click', () => taskbar.close(w));          // the list stays: the next window can be closed too
    line.append(go, x);
    return line;
  }

  const MENU = {
    front: (g) => ({ label: t('rs.js.bar_to_front'), run: () => front(g) }),
    minimise: (g) => ({ label: t('rs.js.bar_minimise'), run: () => taskbar.minimiseAll(g.windows.filter((w) => !w.minimized)) }),
    new: (g) => ({ label: t('rs.js.wb_new'), icon: 'plus', run: () => taskbar.launch(g.appId) }),
    start: (g) => ({ label: t('rs.js.bar_start'), icon: 'plus', run: () => taskbar.launch(g.appId) }),
    pin: (g) => ({ label: t(pinned().length >= MAX_BAR_PINS ? 'rs.js.bar_pin_full' : 'rs.js.bar_pin'), run: () => taskbar.togglePin(g.appId) }),
    unpin: (g) => ({ label: t('rs.js.bar_unpin'), run: () => taskbar.togglePin(g.appId) }),
    left: (g) => ({ label: t('rs.js.bar_left'), run: () => taskbar.movePin(g.appId, pinned().findIndex((p) => p.key === g.key) - 1) }),
    right: (g) => ({ label: t('rs.js.bar_right'), run: () => taskbar.movePin(g.appId, pinned().findIndex((p) => p.key === g.key) + 1) }),
    close: (g) => ({ label: t('rs.js.wb_close'), icon: 'x', danger: true, run: () => taskbar.close(g.windows[0]) }),
    closeAll: (g) => ({ label: t('rs.js.bar_close_all'), icon: 'x', danger: true, keep: true, run: () => show(g.key, 'ask', open ? open.how : 'click') }),
  };

  /** Draws the open list or menu again when its program changed; the focus stays on the same row. */
  function fill(g) {
    const sig = JSON.stringify([g.name, g.pinned, g.appId, g.windows, pinned().map((p) => p.key)]);
    if (sig === open.sig) return;
    open.sig = sig;
    const box = open.node, buttons = () => [...box.querySelectorAll('button')], at = buttons().indexOf(document.activeElement);
    let rows;
    if (open.kind === 'list') rows = [el('div', 'menu-label', String(g.name).slice(0, 80)), ...g.windows.slice(0, MAX_ROWS).map((w) => windowRow(g, w))];
    else if (open.kind === 'ask') {
      rows = [el('div', 'menu-label', t('rs.js.bar_close_ask', { n: g.windows.length })),
        row({ label: t('rs.js.bar_close_all'), icon: 'x', danger: true, run: () => taskbar.closeAll(g.windows) }),
        row({ label: t('rs.js.cancel'), run: () => {} })];
    } else {
      rows = [el('div', 'menu-label', String(g.name).slice(0, 80)),
        ...menuFor(g, { order: pinned().map((p) => p.key), full: pinned().length >= MAX_BAR_PINS }).map((m) => (m.id === 'sep' ? el('div', 'menu-sep') : row({ ...MENU[m.id](g), disabled: m.disabled })))];
    }
    filling = true; box.replaceChildren(...rows); filling = false;
    if (at >= 0) (buttons()[at] || buttons().pop())?.focus();
  }

  function onKey(e) {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true); return; }
    if (e.key === 'Tab') { close(true); return; }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault(); e.stopPropagation();
    const at = e.target;
    // left and right: between a window and its close button; up and down: from row to row
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { at.closest('.winrow')?.querySelector(e.key === 'ArrowRight' ? '.icon-only' : '.menu-item')?.focus(); return; }
    const list = [...open.node.querySelectorAll(at.classList.contains('icon-only') ? '.icon-only' : 'button.menu-item:not(:disabled)')];
    list[(list.indexOf(at) + (e.key === 'ArrowDown' ? 1 : list.length - 1)) % list.length]?.focus();
  }

  const leave = () => {
    clearTimeout(hoverTimer); clearTimeout(leaveTimer);
    leaveTimer = setTimeout(() => { if (open && !(open.how === 'key' && open.node.contains(document.activeElement))) close(); }, LEAVE_MS);
  };

  /* ---------- a button ---------- */
  function make(key) {
    const wrap = el('span', 'tb-wrap'), b = el('button'); b.type = 'button';
    wrap.append(b);
    const x = { wrap, b, g: null, sig: '' };
    items.set(key, x);
    wrap.addEventListener('pointerenter', (e) => {
      if (e.pointerType !== 'mouse' || drag) return;
      clearTimeout(hoverTimer);
      if (node()?.key === key) { clearTimeout(leaveTimer); return; }          // another program's list still goes
      if (x.g.windows.length < 2) return;
      hoverTimer = setTimeout(() => show(key, 'list', 'hover'), HOVER_MS);
    });
    wrap.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') leave(); });
    wrap.addEventListener('focusout', (e) => { if (!filling && open?.key === key && open.how === 'key' && e.relatedTarget && !wrap.contains(e.relatedTarget)) close(); });
    b.addEventListener('pointerdown', (e) => { e.preventDefault(); if (e.pointerType !== 'touch' && e.button === 0 && x.g.pinned) startDrag(key, e.clientX); });
    b.addEventListener('mousedown', (e) => { if (e.button === 1) e.preventDefault(); });          // no scrolling with the middle button
    b.addEventListener('click', (e) => {
      if (swallow) { swallow = false; return; }
      clearTimeout(hoverTimer);
      const was = node();
      if (clickAction(x.g) !== 'list') { close(); pop.close(); taskbar.click(x.g); return; }
      if (was && was.key === key && was.kind === 'list') {
        if (was.how === 'hover') was.how = 'click'; else close();
        return;
      }
      show(key, 'list', e.detail === 0 ? 'key' : 'click');
    });
    b.addEventListener('auxclick', (e) => {
      if (e.button !== 1) return;
      e.preventDefault();
      const what = middleAction(x.g);
      if (what === 'close') { close(); taskbar.close(x.g.windows[0]); }
      else if (what === 'list') show(key, 'list', 'click');
    });
    b.addEventListener('contextmenu', (e) => { e.preventDefault(); clearTimeout(hoverTimer); if (menuFor(x.g).length) show(key, 'menu', 'click'); });
    b.addEventListener('keydown', (e) => {
      if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) { e.preventDefault(); e.stopPropagation(); if (menuFor(x.g).length) show(key, 'menu', 'key'); }
    });
    return x;
  }

  function paint(x, g) {
    x.g = g;
    const sig = JSON.stringify([g.name, g.icon, g.pinned, g.windows]);
    if (sig === x.sig) return;
    x.sig = sig;
    const fresh = programButton(g, 'tbtn' + (stateOf(g) === 'idle' ? ' idle' : ''), 80);
    x.b.className = fresh.className;
    x.b.replaceChildren(...fresh.childNodes);
    if (g.windows.length) x.b.append(el('i', 'run'));
    x.b.setAttribute('aria-label', labelOf(g, t));
    x.b.setAttribute('aria-haspopup', 'menu');
    if (!x.b.hasAttribute('aria-expanded')) x.b.setAttribute('aria-expanded', 'false');
    if (stateOf(g) === 'front') x.b.setAttribute('aria-current', 'true'); else x.b.removeAttribute('aria-current');
    // the name on hover; several windows have their list instead
    x.wrap.querySelector('.tip')?.remove();
    if (g.windows.length < 2) {
      const tip = el('div', 'tip menu'); tip.setAttribute('aria-hidden', 'true'); tip.append(el('b', '', String(g.name).slice(0, 80)));
      if (g.windows.length) tip.append(el('span', '', String(g.windows[0].title || g.name).slice(0, 80)));
      tip.hidden = open?.key === g.key;
      x.wrap.append(tip);
    }
  }

  /** Draws the programs ([] without any). While a button is dragged the new picture waits until it is let go. */
  function render(list) {
    if (drag) { pending = list; return; }
    groups = list;
    const keys = new Set(list.map((g) => g.key));
    for (const [key, x] of items) if (!keys.has(key)) { if (open?.key === key) close(); x.wrap.remove(); items.delete(key); }
    list.forEach((g, i) => {
      const x = items.get(g.key) || make(g.key);
      paint(x, g);
      const at = host.children[i] || null;
      if (at !== x.wrap) { const focused = x.wrap.contains(document.activeElement) ? document.activeElement : null; host.insertBefore(x.wrap, at); focused?.focus(); }
    });
    const o = node();
    if (!o) return;
    const g = items.get(o.key).g, n = g.windows.length;
    if ((o.kind === 'list' && !n) || (o.kind === 'ask' && n < 2)) close(); else fill(g);
  }

  /* ---------- dragging the pinned ones ---------- */
  function startDrag(key, from) {
    const move = (e) => {
      const x = items.get(key);
      if (!x) return;
      if (!drag) {
        if (Math.abs(e.clientX - from) < DRAG_PX) return;
        drag = { key }; close();
      }
      const others = pinned().filter((g) => g.key !== key).map((g) => items.get(g.key).wrap);
      const to = dropIndex(others.map((w) => { const r = w.getBoundingClientRect(); return r.left + r.width / 2; }), e.clientX);
      const before = others[to] || (others.length ? others[others.length - 1].nextSibling : null);
      if (before !== x.wrap && x.wrap.nextSibling !== before) host.insertBefore(x.wrap, before);
      drag.to = to;
    };
    const up = () => {
      removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up);
      if (!drag) return;
      const x = items.get(key), to = drag.to, was = pinned().findIndex((g) => g.key === key);
      drag = null;
      swallow = true; setTimeout(() => { swallow = false; }, 0);          // the click that ends a drag starts nothing
      const next = pending || groups; pending = null;
      render(next);          // back to the order known; a moved pin draws the new one
      if (x && to !== undefined && to !== was) taskbar.movePin(x.g.appId, to);
    };
    // on the window: before the threshold the pointer may be over the neighbour already
    addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up);
  }

  return { render, close };
}
