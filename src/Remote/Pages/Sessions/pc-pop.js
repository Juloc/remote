/* =====================================================================
 * The one popup of the PC bar: under its button, left aligned (or at a point for a right click), inside the session so it goes to full screen with it. One at a time; a press outside or Escape closes it.
 * ===================================================================== */
import { el } from './session-core.js';
import { icon } from './sicons.js';

/** @param {{root: HTMLElement, onClose?: () => void}} o  onClose: the keys go back to the machine */
export function createPop({ root, onClose = () => {}, signal }) {
  let cur = null;
  const close = (refocus = true) => {
    if (!cur) return;
    const c = cur; cur = null;
    c.node.remove(); c.anchor?.setAttribute('aria-expanded', 'false'); c.closed?.();
    if (refocus) onClose();
  };
  document.addEventListener('pointerdown', (e) => { if (cur && !cur.node.contains(e.target) && !cur.anchor?.contains(e.target)) close(false); }, { capture: true, signal });
  document.addEventListener('keydown', (e) => { if (cur && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } }, { capture: true, signal });
  signal?.addEventListener('abort', () => close(false));
  return {
    close, isOpen: () => !!cur, anchor: () => cur?.anchor ?? null,
    /** at: an element (the popup opens under it) or { x, y } on the screen. */
    open(at, content, { cls = '', closed } = {}) {
      close(false);
      const node = el('div', 'xpop ' + cls); node.tabIndex = -1; node.append(content);
      root.append(node);
      const anchor = at instanceof Element ? at : null;
      cur = { node, anchor, closed };
      anchor?.setAttribute('aria-expanded', 'true');
      place(node, anchor ? anchor.getBoundingClientRect() : { left: at.x, bottom: at.y }, anchor ? -6 : 0, anchor ? 8 : 0);
      return node;
    },
    /** Stands the open popup under this place (the desk's title bar names it by x). */
    move(x, y) { if (cur) place(cur.node, { left: x, bottom: y }, 0, 0); },
  };
}

/** Puts a node that is positioned in `root` below a box of the screen, inside the window. */
export function place(node, box, dx = -6, dy = 8) {
  const host = node.offsetParent || document.documentElement, H = host.getBoundingClientRect();
  const x = Math.max(8, Math.min(H.width - node.offsetWidth - 8, box.left - H.left + dx));
  const y = Math.max(4, box.bottom - H.top + dy);
  node.style.left = x + 'px'; node.style.top = y + 'px';
  node.style.maxHeight = Math.max(120, H.height - y - 8) + 'px';
}

/* ---------- the lists of the program bar below the picture (bar-programs.js), moved from the old PC bar ---------- */

/** A menu or list that opens under/over an anchor, one at a time; a tap outside, Escape or a choice closes it. `signal` ends its listeners on the document (the bands were built again). */
export function createPopups(signal) {
  let open = null;       // { node, anchor }
  const close = () => { if (!open) return; open.node.hidden = true; open.anchor.setAttribute('aria-expanded', 'false'); open = null; };
  document.addEventListener('pointerdown', (e) => { if (open && !open.node.contains(e.target) && !open.anchor.contains(e.target)) close(); }, { capture: true, signal });
  document.addEventListener('keydown', (e) => { if (open && e.key === 'Escape') { e.preventDefault(); close(); } }, { signal });
  return {
    close, isOpen: () => !!open, has: (node) => !!open && open.node === node,
    toggle(node, anchor) { const was = open && open.node === node; close(); if (was) return false; node.hidden = false; anchor.setAttribute('aria-expanded', 'true'); open = { node, anchor }; return true; },
    show(node, anchor) { close(); node.hidden = false; anchor.setAttribute('aria-expanded', 'true'); open = { node, anchor }; },
  };
}

const noFocus = (b) => b.addEventListener('pointerdown', (e) => e.preventDefault());
export const menuItem = (it, close) => {
  if (it.sep) return el('div', 'menu-sep');
  if (it.head) return el('div', 'menu-label', it.head);
  const b = el('button', 'menu-item' + (it.danger ? ' danger' : '')); b.type = 'button'; b.setAttribute('role', 'menuitem');
  if (it.icon) b.append(icon(it.icon));
  b.append(el('span', '', it.label));
  if (it.checked !== undefined) b.setAttribute('aria-checked', String(!!it.checked));
  if (it.disabled) b.disabled = true;
  const trail = it.value !== undefined ? it.value : it.trail;
  if (trail !== undefined && trail !== null) b.append(trail instanceof Node ? trail : el('span', 'menu-value', String(trail)));
  noFocus(b);
  b.addEventListener('click', () => { if (!it.keep) close(); it.run(); });
  return b;
};
