/* =====================================================================
 * The side "this device" of the files menu (docs/DECISIONS.md 50, the approved drawing). A browser shows no folder of the device by itself, so the person chooses one (or some files) once; then it stands here like a folder:
 * its folders open, each row goes to the computer with one press on its arrow. Nothing is read before it is sent, and nothing is kept when the page goes.
 * Names are foreign data: textContent only. Without a DOM: entriesAt (tests/frontend/session/file-device.test.mjs).
 * ===================================================================== */
import { t } from './i18n.js';
import { el } from './session-core.js';
import { sign } from './session-signs.js';
import { fmtSize } from './files-logic.js';

/** What stands in the folder `at` (its parts) of the chosen files [{ path, file }]: folders first, each { name, dir, size, items }, items as they are sent (paths from this entry on). */
export function entriesAt(chosen, at) {
  const out = new Map(), prefix = at.length ? at.join('/') + '/' : '';
  for (const { path, file } of chosen) {
    if (!path.startsWith(prefix)) continue;
    const rest = path.slice(prefix.length), cut = rest.indexOf('/'), name = cut < 0 ? rest : rest.slice(0, cut), dir = cut >= 0, key = (dir ? 'd' : 'f') + name;
    let e = out.get(key);
    if (!e) out.set(key, e = { name, dir, size: 0, items: [] });
    e.size += file.size; e.items.push({ path: rest, file });
  }
  return [...out.values()].sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name));
}
export const kindOf = (e) => (e.dir || e.isDirectory ? 'dir' : /\.(png|jpe?g|gif|webp|svg|heic|bmp)$/i.test(e.name) ? 'im' : 'file');
export function chip(e) { const kind = kindOf(e), c = el('span', 'xk ' + kind); c.append(sign(kind === 'dir' ? 'folder' : kind === 'im' ? 'image' : 'file')); return c; }

/** o: { phone: () => boolean, to: () => name of the computer, send: (items) => void, pick: (folder: boolean) => Promise<{path, file}[]> } */
export function createDeviceSide(o) {
  let chosen = [], at = [], marked = '';
  const node = el('div', 'fc'), head = el('div', 'fh'), rows = el('div', 'fcl');
  node.append(head, rows);
  const small = (name, label, run, cls = '') => { const b = el('button', 'xib ' + cls); b.type = 'button'; b.title = label; b.setAttribute('aria-label', label); b.append(sign(name)); b.addEventListener('click', (e) => { e.stopPropagation(); run(); }); return b; };
  const choose = async (folder) => { const list = await o.pick(folder); if (!list.length) return; chosen = list; at = []; marked = ''; const tops = entriesAt(chosen, []); if (tops.length === 1 && tops[0].dir) at = [tops[0].name]; paint(); };
  function paint() {
    const lead = el('span', 'dv'); lead.append(sign(o.phone() ? 'phone' : 'laptop'));
    const root = chosen.length && at.length === 1 && entriesAt(chosen, []).length === 1;
    head.replaceChildren(lead, ...(at.length && !root ? [small('left', t('rs.js.f.up'), () => { at = at.slice(0, -1); paint(); })] : []), el('b', 'cut grow', at.length ? at[at.length - 1] : t(o.phone() ? 'rs.js.fm.phone' : 'rs.js.fm.device')), ...(chosen.length ? [small('folder', t('rs.js.fm.other_folder'), () => choose(true))] : []));
    if (!chosen.length) {
      const box = el('div', 'fce'), b = el('button', 'mb'), f = el('button', 'mb'); b.type = f.type = 'button';
      b.append(sign('folder'), document.createTextNode(t('rs.js.fm.choose_folder'))); b.addEventListener('click', () => choose(true));
      f.append(sign('file'), document.createTextNode(t('rs.js.fm.choose_files'))); f.addEventListener('click', () => choose(false));
      box.append(b, f); rows.replaceChildren(box); return;
    }
    rows.replaceChildren(...entriesAt(chosen, at).slice(0, 500).map((e) => {
      const r = el('div', 'ff' + (marked === e.name ? ' on' : '')); r.title = e.name; r.draggable = false;
      r.append(chip(e), el('span', 'cut grow', e.name), el('small', '', fmtSize(e.size)), small('right', t('rs.js.fm.to', { name: o.to() }), () => o.send(e.items), 'mv'));
      r.addEventListener('click', () => { if (e.dir && (marked === e.name || o.phone())) { at = [...at, e.name]; marked = ''; } else marked = e.name; paint(); });
      return r;
    }));
  }
  paint();
  return { node, paint };
}
