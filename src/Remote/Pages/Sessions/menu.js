/* =====================================================================
 * The menus in the slim top row of a session: a button with a list under it. Written as DOM nodes (SEC-05), every text comes from the caller.
 *   const m = createMenus(container);
 *   m.add(label, () => [{ label, run, checked, disabled }, { sep: true }, { head: 'Group' }])      one menu (the items are asked when it opens, so they show the state of then)
 *   m.addAll(label, [{ label, items }, ...])                                                       one button with all the groups below each other (a phone)
 * One menu is open at a time; Escape, a click outside and a choice close it. A menu never takes the focus from the remote keyboard (the focus returns to the stage).
 * ===================================================================== */
import { el } from './session-core.js';

export function createMenus(container, { onClose = () => {} } = {}) {
  let open = null;                      // { button, list }
  const close = () => { if (!open) return; open.list.remove(); open.button.setAttribute('aria-expanded', 'false'); open = null; onClose(); };
  document.addEventListener('pointerdown', (e) => { if (open && !open.list.contains(e.target) && !open.button.contains(e.target)) close(); }, true);
  document.addEventListener('keydown', (e) => { if (open && e.key === 'Escape') { e.preventDefault(); close(); } });

  function fill(list, items) {
    for (const it of items) {
      if (it.sep) { list.append(el('hr', 'rs-menu-sep')); continue; }
      if (it.head) { list.append(el('div', 'rs-menu-head', it.head)); continue; }
      const b = el('button', 'rs-menu-item', it.label); b.type = 'button'; b.setAttribute('role', it.checked === undefined ? 'menuitem' : 'menuitemcheckbox');
      if (it.checked !== undefined) b.setAttribute('aria-checked', String(!!it.checked));
      if (it.disabled) b.disabled = true;
      b.addEventListener('pointerdown', (e) => e.preventDefault());
      b.addEventListener('click', () => { close(); it.run(); });
      list.append(b);
    }
  }
  function add(label, itemsOf, { cls = '' } = {}) {
    const wrap = el('div', 'rs-menu-wrap');
    const button = el('button', 'rs-btn rs-menu-btn' + (cls ? ' ' + cls : ''), label); button.type = 'button'; button.title = label;
    button.setAttribute('aria-haspopup', 'menu'); button.setAttribute('aria-expanded', 'false');
    button.addEventListener('pointerdown', (e) => e.preventDefault());
    button.addEventListener('click', () => {
      const was = open && open.button === button; close(); if (was) return;
      const list = el('div', 'rs-menu'); list.setAttribute('role', 'menu'); list.setAttribute('aria-label', label);
      fill(list, itemsOf());
      wrap.append(list); button.setAttribute('aria-expanded', 'true'); open = { button, list };
      const r = list.getBoundingClientRect(); if (r.right > innerWidth - 4) list.classList.add('end');      // does not run out of the right edge
    });
    wrap.append(button); container.append(wrap);
    return button;
  }
  function addAll(label, groups, opts) {
    return add(label, () => groups.flatMap((g, i) => { const items = typeof g.items === 'function' ? g.items() : g.items; return items.length ? [...(i ? [{ sep: true }] : []), { head: g.label }, ...items] : []; }), opts);
  }
  /** A list under any element (a chip of the window bar): the same list, fixed under the anchor, kept inside the screen. */
  function popup(anchor, items) {
    close();
    const list = el('div', 'rs-menu pop'); list.setAttribute('role', 'menu');
    fill(list, items);
    (anchor.closest('.rs-session') || document.body).append(list);
    const r = anchor.getBoundingClientRect();
    list.style.left = Math.max(4, Math.min(r.left, innerWidth - list.offsetWidth - 4)) + 'px';
    list.style.top = r.bottom + 'px';
    open = { button: anchor, list };
  }
  /** Closes the open menu only when it hangs under something inside <code>container</code> (the chips of the window bar), so a menu of the menu row stays. */
  function closeIn(container) { if (open && container.contains(open.button)) close(); }
  return { add, addAll, popup, close, closeIn, isOpen: () => !!open };
}
