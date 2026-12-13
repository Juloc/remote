/* =====================================================================
 * The file panel of an SSH connection (docs/PARITY-0.37.md, "Browse and download files"): a sheet that lists a folder of the computer (over SFTP, read-only), goes up and down, and downloads a file or a folder as a ZIP.
 * The server does the work (GET /api/remote/sftp/{id}, SessionDoors.cs): this file only draws the list and builds the links. Texts only as textContent (SEC-05); a link is a plain address of this server, the browser downloads it itself.
 * ===================================================================== */
import { t, fmtDate } from './i18n.js';
import { el } from './session-core.js';
import { bodyMsg } from './i18n-errors.js';
import { icon } from './sicons.js';

/** A size for a person: 1.2 MB. */
export function fmtSize(n) {
  if (!Number.isFinite(n) || n < 0) return '';
  if (n < 1024) return n + ' B';
  const u = ['KB', 'MB', 'GB', 'TB']; let v = n / 1024, i = 0;
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
  return v.toFixed(v < 10 ? 1 : 0) + ' ' + u[i];
}

/** The address of one operation of the door (the path goes in the query, encoded). */
export const filesUrl = (connId, op, path) => `/api/remote/sftp/${encodeURIComponent(connId)}?op=${op}&path=${encodeURIComponent(path || '')}`;

/** sheet: a createSheet() result; connId: the connection; say: a note. Returns { toggle(), open() }. */
export function createFilesPanel({ sheet, connId, say }) {
  let current = '', busy = 0;
  const body = el('div', 'fp');
  const head = el('div', 'fp-head'), list = el('div', 'fp-list');
  body.append(head, list); sheet.setBody(body);

  const row = (cls, ...kids) => { const r = el('div', 'fp-row ' + cls); r.append(...kids); return r; };
  const link = (text, href, cls = 'btn sm') => { const a = el('a', cls, text); a.href = href; a.download = ''; a.rel = 'noopener'; return a; };

  async function load(path) {
    const mine = ++busy;
    list.replaceChildren(el('p', 'fp-note', t('rs.js.files_loading')));
    let data = null, err = '';
    try {
      const r = await fetch(filesUrl(connId, 'list', path), { headers: { 'X-Base': '1' }, signal: AbortSignal.timeout(30000) });
      data = await r.json().catch(() => ({}));
      if (!r.ok) { err = bodyMsg(data, r.status) || t('rs.js.files_failed'); data = null; }
    } catch { err = t('rs.js.files_failed'); }
    if (mine !== busy) return;
    if (!data) { list.replaceChildren(el('p', 'fp-note', err)); return; }
    current = data.path;
    head.replaceChildren(el('span', 'fp-path', data.path), link(t('rs.js.files_zip'), filesUrl(connId, 'zip', data.path)));
    list.replaceChildren();
    if (data.parent) { const b = el('button', 'btn fp-name', '..'); b.type = 'button'; b.prepend(icon('up')); b.addEventListener('click', () => load(data.parent)); list.append(row('up', b)); }
    if (!data.entries.length) list.append(el('p', 'fp-note', t('rs.js.files_empty')));
    for (const e of data.entries) {
      const full = data.path.replace(/\/$/, '') + '/' + e.name;
      if (e.isDirectory) {
        const b = el('button', 'btn fp-name', e.name); b.type = 'button'; b.prepend(icon('folder')); b.addEventListener('click', () => load(full));
        list.append(row('dir', b, link(t('rs.js.files_zip'), filesUrl(connId, 'zip', full))));
      } else if (e.isLink) {
        list.append(row('link', el('span', 'fp-name', e.name)));
      } else {
        list.append(row('file', el('span', 'fp-name', e.name), el('span', 'fp-size', fmtSize(e.size)), el('span', 'fp-date', fmtDate(e.modified, { dateStyle: 'short' })), link(t('rs.js.files_download'), filesUrl(connId, 'get', full))));
      }
    }
  }
  return {
    open() { sheet.open(); load(current); },
    toggle() { if (sheet.isOpen()) sheet.close(); else { sheet.open(); load(current); } },
  };
}
