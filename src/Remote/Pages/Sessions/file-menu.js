/* =====================================================================
 * The menu of a file row and the folder picker of "copy to …" (docs/DECISIONS.md 42): dialogs, so the keyboard stays in them and Escape closes them; on a phone they come from below. Names are textContent only.
 * ===================================================================== */
import { t } from './i18n.js';
import { el } from './session-core.js';
import { icon } from './sicons.js';
import { createFileList } from './file-list.js';

function dialog(cls, label) {
  const d = el('dialog', cls);
  d.setAttribute('aria-label', label);
  d.addEventListener('click', (e) => { if (e.target === d) d.close(); });          // a press beside it
  d.addEventListener('keydown', (e) => e.stopPropagation());                         // the keys are not for the machine
  d.addEventListener('close', () => d.remove());
  return d;
}

/** rows: [{ label, sub?, icon, run }]. anchor: the menu stands under it on a computer. */
export function openMenu({ title, rows, anchor, phone }) {
  const d = dialog('f-menu' + (phone ? ' sheet-like' : ''), title);
  const box = el('div', 'f-menu-box');
  box.append(el('h2', 'f-menu-title', title));
  for (const r of rows) {
    const b = el('button', 'btn ghost f-menu-row'); b.type = 'button';
    const text = el('span', 'f-menu-text'); text.append(el('span', '', r.label));
    if (r.sub) text.append(el('span', 'f-menu-sub', r.sub));
    b.append(icon(r.icon), text);
    b.addEventListener('click', () => { d.close(); r.run(); });
    box.append(b);
  }
  box.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const all = [...box.querySelectorAll('.f-menu-row')], at = all.indexOf(document.activeElement);
    e.preventDefault();
    all[(at + (e.key === 'ArrowDown' ? 1 : all.length - 1)) % all.length]?.focus();
  });
  d.append(box);
  document.body.append(d);
  d.showModal();
  if (!phone && anchor) {
    const a = anchor.getBoundingClientRect(), w = d.offsetWidth, h = d.offsetHeight;
    d.style.margin = '0';
    d.style.left = Math.max(8, Math.min(a.right - w, innerWidth - w - 8)) + 'px';
    d.style.top = Math.max(8, Math.min(a.bottom + 4, innerHeight - h - 8)) + 'px';
  }
  box.querySelector('.f-menu-row')?.focus();
}

/** Where to copy to: a server and one of its folders. Resolves { server, folder } or null. */
export function pickFolder({ title, servers, start, folderOf }) {
  return new Promise((resolve) => {
    let chosen = null;
    const d = dialog('rs-sheet f-pick', title), select = el('select', 'f-pick-server');
    select.setAttribute('aria-label', t('rs.js.f.server'));
    for (const s of servers) { const opt = el('option', '', s.folder ? `${s.name} (${s.folder})` : s.name); opt.value = s.id; select.append(opt); }
    select.value = start.id;
    const list = createFileList({ server: start, folder: folderOf(start.id), pick: true, mouse: () => false });
    select.addEventListener('change', () => { const s = servers.find((x) => x.id === select.value); if (s) list.setServer(s, folderOf(s.id)); });
    const here = el('button', 'btn sm primary', t('rs.js.f.copy_here')), no = el('button', 'btn sm', t('rs.js.cancel'));
    here.type = no.type = 'button';
    here.addEventListener('click', () => { if (!list.path()) return; chosen = { server: list.server(), folder: list.path() }; d.close(); });
    no.addEventListener('click', () => d.close());
    const row = el('div', 'f-ask-row'); row.append(here, no);
    d.append(el('h2', '', title), select, list.node, row);
    d.addEventListener('close', () => resolve(chosen));
    document.body.append(d);
    d.showModal();
    list.load();
  });
}
