/* =====================================================================
 * The menu of the terminal, drawn (docs/DECISIONS.md 43): the value in the head, the rows of term-menu-model.js, "Mehr". Mouse, finger and keyboard: arrows, Home and End move, Enter chooses, Escape or Tab
 * close it and give the focus back. A press never takes the focus from the terminal (the soft keyboard stays). Every text is set with textContent (SEC-05).
 * ===================================================================== */
import { el } from './session-core.js';
import { icon } from './sicons.js';
import { t } from './i18n.js';
import { visible } from './term-menu-model.js';

const HEAD_MAX = 600;

/**
 * @param {{host: HTMLElement, x: number, y: number, model: object, run: (row: object) => void, onClose: (byKey: boolean) => void, focus: boolean}} o  x, y: client coordinates; focus: the keyboard goes into the menu.
 * @returns {{ update(model: object): void, close(): void, node: HTMLElement }}
 */
export function openTermMenu(o) {
  let model = o.model, more = false, open = true;
  const node = el('div', 'term-menu'); node.setAttribute('role', 'menu'); node.tabIndex = -1;

  const items = () => [...node.querySelectorAll('[role="menuitem"]')];
  function button(id, iconName, text, fn, disabled = false) {
    const b = el('button', ''); b.type = 'button'; b.setAttribute('role', 'menuitem'); b.tabIndex = -1; b.dataset.id = id;
    b.append(icon(iconName), el('span', '', text));
    if (disabled) b.setAttribute('aria-disabled', 'true');
    b.addEventListener('pointerdown', (e) => e.preventDefault());
    b.addEventListener('mousedown', (e) => e.preventDefault());
    b.addEventListener('click', (e) => { e.stopPropagation(); if (b.getAttribute('aria-disabled') !== 'true') fn(); });
    return b;
  }
  function draw() {
    const held = node.contains(document.activeElement) ? document.activeElement.dataset.id : null;
    const nodes = [];
    if (model.head !== null && !more) {
      const full = visible(model.head);
      nodes.push(el('div', 'term-menu-head', full.length > HEAD_MAX ? full.slice(0, HEAD_MAX) + '…' : full));
    }
    if (more) nodes.push(button('back', 'up', t('rs.js.tm.back'), () => turn(false)));
    for (const r of more ? model.more : model.items) {
      nodes.push(button(r.id + (r.arg ? ':' + r.arg : ''), r.icon, t(r.key, r.params), () => { close(); o.run(r); }, !!r.disabled));
    }
    if (!more && model.more.length) nodes.push(button('more', 'more', t('rs.js.tm.more'), () => turn(true)));
    node.replaceChildren(...nodes);
    if (held !== null) (items().find((b) => b.dataset.id === held) || items()[0])?.focus();
    place();
  }
  function turn(on) { const keys = node.contains(document.activeElement); more = on; draw(); if (keys) items()[0]?.focus(); }

  function place() {
    if (!node.isConnected) return;
    const h = o.host.getBoundingClientRect(), w = node.offsetWidth, height = node.offsetHeight;
    node.style.left = Math.max(4, Math.min(o.x - h.left, h.width - w - 4)) + 'px';
    node.style.top = Math.max(4, Math.min(o.y - h.top, h.height - height - 4)) + 'px';
  }

  const outside = (e) => { if (!node.contains(e.target)) close(); };
  function close(byKey = false) {
    if (!open) return;
    open = false;
    const had = node.contains(document.activeElement);
    document.removeEventListener('pointerdown', outside, true);
    node.remove();
    o.onClose(byKey || had);
  }
  node.addEventListener('keydown', (e) => {
    const list = items(), at = list.indexOf(document.activeElement);
    const to = { ArrowDown: at + 1, ArrowUp: at < 0 ? -1 : at - 1, Home: 0, End: -1 }[e.key];
    e.stopPropagation();
    if (to !== undefined) { e.preventDefault(); list[(to + list.length) % list.length]?.focus(); return; }
    if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); if (more && e.key === 'Escape') turn(false); else close(true); }
    else if (e.key === 'ArrowLeft' && more) { e.preventDefault(); turn(false); }
    else if (e.key === 'ArrowRight' && at >= 0 && list[at].dataset.id === 'more') { e.preventDefault(); turn(true); }
  });
  node.addEventListener('contextmenu', (e) => { e.preventDefault(); e.stopPropagation(); });

  o.host.appendChild(node);
  draw();
  document.addEventListener('pointerdown', outside, true);
  if (o.focus) items()[0]?.focus({ preventScroll: true });
  return { update(next) { if (open) { model = next; if (!model.more.length) more = false; draw(); } }, close: () => close(), node };
}
