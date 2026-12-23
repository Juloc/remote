/* =====================================================================
 * The one suggestion when a password is asked for (decision 41): a pill floating over the lower edge of the picture, on the soft keyboard when that is open. Key icon, "Passwort von <entry>" (a phone: only the
 * name), "Einsetzen" and a cross; with several fitting entries a small arrow lists them. A locked vault offers "Tresor entsperren". When it shows and goes is createSuggestion (vault-ui-logic.js).
 * It never takes the focus (pointerdown is cancelled, nothing focuses it), so the soft keyboard stays up. Every text is set with textContent (SEC-05).
 * ===================================================================== */
import { vt } from './vault-i18n.js';
import { el, icon, iconButton, find } from './vault-icons.js';
import { floatBottom } from './vault-phone-logic.js';

/**
 * @param {{root: HTMLElement, stage?: HTMLElement, logic: any, state: () => {ready: boolean, unlocked: boolean, hits: any[]}, phone: () => boolean,
 *   insert: (item: any) => any, unlock: () => void, leave: () => void}} o
 *   leave: the suggestion held the focus (a keyboard) and goes: the focus goes back to the machine.
 */
export function mountSuggestion({ root, stage, logic, state, phone, insert, unlock, leave }) {
  const node = el('div', 'vt-sug'); node.hidden = true;
  node.setAttribute('role', 'region'); node.setAttribute('aria-label', vt('button'));
  root.append(node);
  let sig = '', listed = false, frame = 0;

  const noFocus = (b) => { b.addEventListener('pointerdown', (e) => e.preventDefault()); b.addEventListener('mousedown', (e) => e.preventDefault()); return b; };
  const button = (key, cls, text, fn) => { const b = noFocus(el('button', cls, text)); b.type = 'button'; b.dataset.f = key; b.addEventListener('click', fn); return b; };

  function place() {
    frame = 0;
    if (node.hidden || !stage) return;
    const vv = globalThis.visualViewport;
    const r = stage.getBoundingClientRect();
    const { bottom } = floatBottom({ layoutHeight: document.documentElement.clientHeight, vv: vv ? { height: vv.height, offsetTop: vv.offsetTop } : null, stageBottom: r.bottom });
    node.style.bottom = bottom + 'px';
    node.style.left = r.left + r.width / 2 + 'px';
    node.style.maxWidth = Math.max(0, r.width - 16) + 'px';
  }
  const schedule = () => { if (!frame && typeof requestAnimationFrame === 'function') frame = requestAnimationFrame(place); };
  const vv = globalThis.visualViewport;
  vv?.addEventListener('resize', schedule); vv?.addEventListener('scroll', schedule);
  globalThis.addEventListener?.('resize', schedule); globalThis.addEventListener?.('scroll', schedule, true);
  if (typeof ResizeObserver === 'function' && stage) new ResizeObserver(schedule).observe(stage);

  function hadFocus() { return !!document.activeElement && !!find(node, (n) => n === document.activeElement); }

  /** Draws again what changed; also called after every change of the vault. */
  function paint() {
    const view = logic.view(state());
    const next = !view ? '' : view.locked ? 'locked' : view.hits.map((h) => h.item.id).join(',') + (phone() ? 'p' : '');
    if (!view) listed = false;
    const now = next + (listed ? '+' : '');
    if (now === sig) return;
    sig = now;
    const had = hadFocus();
    node.hidden = !view;
    if (!view) { node.replaceChildren(); if (had) leave(); return; }
    const row = el('div', 'vt-sug-row');
    let list = null;
    row.append(icon('key'));
    if (view.locked) row.append(button('unlock', 'vt-act vt-primary', vt('unlock_title'), unlock));
    else {
      const first = view.hits[0].item;
      const text = el('span', 'vt-sug-text', phone() ? first.name : vt('suggest', { name: first.name })); text.setAttribute('aria-live', 'polite');
      row.append(text, button('insert', 'vt-act vt-primary', vt('insert'), () => insert(first)));
      if (view.hits.length > 1) {
        const arrow = noFocus(iconButton(listed ? 'chevron-down' : 'up', vt('suggest_more'), () => { listed = !listed; paint(); }, 'vt-sug-arrow')); arrow.dataset.f = 'more';
        arrow.setAttribute('aria-expanded', String(listed));
        row.append(arrow);
        if (listed) {
          list = el('div', 'vt-sug-list');
          for (const { item } of view.hits) {
            const b = button('i:' + item.id, 'vt-sug-item', '', () => { listed = false; insert(item); paint(); });
            b.append(el('span', 'vt-name', item.name), el('span', 'vt-user', item.login?.username ?? ''));
            list.append(b);
          }
        }
      }
    }
    const x = noFocus(iconButton('x', vt('not_now'), () => { logic.dismiss(); paint(); })); x.dataset.f = 'x';
    row.append(x);
    const key = had ? document.activeElement.dataset?.f : null;
    node.replaceChildren(...(list ? [list, row] : [row]));
    if (key) find(node, (n) => n.dataset?.f === key)?.focus();
    place();
  }
  node.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    e.preventDefault(); e.stopPropagation();
    if (listed) listed = false; else logic.dismiss();
    paint();
  });
  return { paint, node };
}
