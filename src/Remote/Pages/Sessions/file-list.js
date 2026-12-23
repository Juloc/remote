/* =====================================================================
 * One file list (docs/DECISIONS.md 42): the server's name and the folder as pressable parts, up, refresh; rows with icon, name, size and date; a press opens a folder; one "more" button per row; several rows can be marked (Ctrl,
 * Shift; on a phone a long press starts it). It only lists (GET /api/remote/sftp/{id}?op=list) and says what was asked for; files-panel.js does it. Thousands of entries are drawn a part at a time, with one listener for all.
 * Names and paths are foreign data: textContent only.
 * ===================================================================== */
import { t, fmtDate } from './i18n.js';
import { el } from './session-core.js';
import { bodyMsg } from './i18n-errors.js';
import { icon } from './sicons.js';
import { askPatiently, CHUNK_ROWS, filesUrl, fmtSize, joinPath, mark, noMarks, parentOf, pathParts } from './files-logic.js';
import { dragRows, dropZone } from './file-drag.js';
import { chip } from './file-device.js';
import { sign } from './session-signs.js';

const LONG_PRESS_MS = 500, MOVE_PX = 10;

/**
 * @param {{server: {id: string, name: string}, folder?: string, pick?: boolean, mouse: () => boolean, onMenu?: (items: object[], anchor: Element) => void, onFolder?: (path: string) => void,
 *          onName?: (anchor: Element) => void, onDrop?: (plan: object, source: object, dt: DataTransfer, folder: string) => void, writes?: () => boolean, actions?: Element[]}} o
 * pick: only folders, to choose one. mouse: rows can be dragged.
 */
export function createFileList(o) {
  let server = o.server, remembered = true, path = o.folder || '', entries = [], shown = 0, marks = noMarks(), marking = false, seq = 0, byName = new Map();
  const node = el('div', 'fl'), head = el('div', 'fl-head'), title = el('div', 'fl-title'), crumbs = el('nav', 'fl-crumbs'), bar = el('div', 'fl-marked'), rowsEl = el('div', 'fl-rows');
  rowsEl.setAttribute('role', 'list'); bar.hidden = true;
  const tool = (name, label, run) => { const b = el('button', 'btn ghost icon-only fl-tool'); b.type = 'button'; b.title = t(label); b.setAttribute('aria-label', t(label)); b.append(icon(name)); b.addEventListener('click', run); return b; };
  const name = el(o.onName ? 'button' : 'span', o.onName ? 'btn ghost sm fl-server' : 'fl-server');
  if (o.onName) { name.type = 'button'; name.addEventListener('click', () => o.onName(name)); }
  const up = tool('up', 'rs.js.f.up', () => { const p = parentOf(path); if (p !== null) load(p); });
  title.append(name, up, tool('refresh', 'rs.js.f.refresh', () => load(path)), ...(o.actions || []));
  head.append(title, crumbs);
  node.append(head, bar, rowsEl);

  const items = (names) => names.map((n) => byName.get(n)).filter(Boolean).map((e) => ({ ...e, path: joinPath(path, e.name) }));
  const note = (text) => rowsEl.replaceChildren(el('p', 'fl-note', text));

  function row(e) {
    const r = el('div', 'fl-row' + (e.isDirectory ? ' dir' : e.isLink ? ' link' : '') + (marks.marked.has(e.name) ? ' on' : ''));
    r.setAttribute('role', 'listitem'); r.dataset.name = e.name;
    const main = el('button', 'fl-main'); main.type = 'button';
    main.append(chip(e), el('span', 'fl-name', e.name), el('span', 'fl-size', e.isDirectory || e.isLink ? '' : fmtSize(e.size)), el('span', 'fl-date', e.isLink ? t('rs.js.f.link') : fmtDate(e.modified, { dateStyle: 'short' })));
    r.append(main);
    if (o.onFetch && !e.isLink) {
      const get = el('button', 'xib mv fl-get'); get.type = 'button'; get.title = t('rs.js.fm.here'); get.setAttribute('aria-label', t('rs.js.fm.here')); get.append(sign(e.isDirectory ? 'archive' : 'left')); r.append(get);
    }
    if (!o.pick) {
      const more = el('button', 'btn ghost icon-only fl-more'); more.type = 'button'; more.setAttribute('aria-label', t('rs.js.f.more', { name: e.name })); more.append(icon('more'));
      r.append(more);
    }
    if (o.mouse() && !o.pick && !e.isLink) r.draggable = true;
    return r;
  }
  function more() {
    rowsEl.querySelector('.fl-next')?.remove();
    const next = entries.slice(shown, shown + CHUNK_ROWS);
    rowsEl.append(...next.map(row));
    shown += next.length;
    if (shown < entries.length) {
      const b = el('button', 'btn sm fl-next', t('rs.js.f.show_more', { n: entries.length - shown })); b.type = 'button'; b.addEventListener('click', more);
      rowsEl.append(b);
    }
  }
  function paintMarks() {
    for (const r of rowsEl.querySelectorAll('.fl-row')) { const on = marks.marked.has(r.dataset.name); r.classList.toggle('on', on); r.firstChild.setAttribute('aria-pressed', String(on)); }
    bar.hidden = marks.marked.size < 2 && !marking;
    if (bar.hidden) return;
    const act = el('button', 'btn sm', t('rs.js.f.actions')), clear = el('button', 'btn sm ghost', t('rs.js.f.unmark'));
    act.type = clear.type = 'button';
    act.addEventListener('click', () => { if (marks.marked.size) o.onMenu?.(items([...marks.marked]), act); });
    clear.addEventListener('click', clearMarks);
    bar.replaceChildren(el('span', 'fl-count', t('rs.js.f.marked', { n: marks.marked.size })), act, clear);
  }
  function clearMarks() { marks = noMarks(); marking = false; paintMarks(); }
  function setMark(n, mods) {
    marks = mark(marks, entries.map((e) => e.name), n, mods);
    if (!marks.marked.size) marking = false;
    paintMarks();
  }

  function paintHead() {
    if (o.onName) { const words = el('span', 'fl-server-name', server.name); name.replaceChildren(words, icon('down')); } else name.textContent = server.name;
    up.disabled = parentOf(path) === null;
    crumbs.replaceChildren();
    if (!path) return;
    for (const p of pathParts(path)) { const b = el('button', 'fl-crumb', p.name); b.type = 'button'; b.addEventListener('click', () => load(p.path)); crumbs.append(b); }
    crumbs.scrollLeft = crumbs.scrollWidth;
  }

  let asking = null;
  async function load(to) {
    const mine = ++seq, conn = server.id;
    asking?.abort(); asking = new AbortController();          // what is asked for no longer matters gives its place back
    note(t('rs.js.files_loading'));
    const r = await askPatiently(filesUrl(conn, 'list', to), { signal: asking.signal });
    if (!r || mine !== seq) return;
    const ok = r.status >= 200 && r.status < 300, data = ok ? r.data : null, err = ok ? '' : (r.status && bodyMsg(r.data, r.status)) || t('rs.js.files_failed');
    if (!data) {
      if (to && remembered) return load('');          // a remembered folder that is gone: the home folder
      entries = []; remembered = true; note(err);
      const help = o.onProblem?.(r.data?.error || '', server); if (help) rowsEl.append(help);          // a button that does what the sentence says
      return;
    }
    path = data.path; remembered = false;
    entries = o.pick ? data.entries.filter((e) => e.isDirectory) : data.entries;
    byName = new Map(entries.map((e) => [e.name, e]));
    shown = 0; clearMarks(); paintHead();
    rowsEl.replaceChildren();
    if (!entries.length) note(t('rs.js.files_empty')); else more();
    rowsEl.scrollTop = 0;
    o.onFolder?.(path);
  }

  // one listener for all rows
  let pressed = 0, start = null, swallow = false, touch = false;
  const stopPress = () => { clearTimeout(pressed); start = null; };
  rowsEl.addEventListener('pointerdown', (ev) => {
    touch = ev.pointerType === 'touch'; swallow = false;
    const r = ev.target.closest('.fl-row');
    if (!r || !touch || o.pick || ev.target.closest('.fl-more')) return;
    start = { x: ev.clientX, y: ev.clientY };
    pressed = setTimeout(() => { swallow = true; marking = true; setMark(r.dataset.name, { ctrl: !marks.marked.has(r.dataset.name) }); }, LONG_PRESS_MS);
  });
  rowsEl.addEventListener('pointermove', (ev) => { if (start && Math.hypot(ev.clientX - start.x, ev.clientY - start.y) > MOVE_PX) stopPress(); });
  for (const type of ['pointerup', 'pointercancel']) rowsEl.addEventListener(type, stopPress);
  rowsEl.addEventListener('click', (ev) => {
    const r = ev.target.closest('.fl-row'); if (!r) return;
    if (swallow) { swallow = false; return; }
    const e = byName.get(r.dataset.name); if (!e) return;
    const moreBtn = ev.target.closest('.fl-more');
    if (ev.target.closest('.fl-get')) return o.onFetch(items([e.name])[0]);
    if (moreBtn) return o.onMenu?.(items(marks.marked.has(e.name) ? [...marks.marked] : [e.name]), moreBtn);
    const mods = { ctrl: ev.ctrlKey || ev.metaKey, shift: ev.shiftKey };
    if (!o.pick && (mods.ctrl || mods.shift)) return setMark(e.name, mods);
    if (marking) return setMark(e.name, { ctrl: true });
    if (e.isDirectory) return load(joinPath(path, e.name));
    if (touch && ev.detail > 0) return o.onMenu?.(items([e.name]), r);
    setMark(e.name, {});
  });
  rowsEl.addEventListener('contextmenu', (ev) => {
    const r = ev.target.closest('.fl-row'); if (!r || o.pick) return;
    ev.preventDefault();
    if (touch) return;          // the long press marks
    if (!marks.marked.has(r.dataset.name)) setMark(r.dataset.name, {});
    o.onMenu?.(items([...marks.marked]), r.querySelector('.fl-more'));
  });
  node.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && marks.marked.size) { ev.preventDefault(); ev.stopPropagation(); clearMarks(); } });
  rowsEl.addEventListener('scroll', () => { if (shown < entries.length && rowsEl.scrollTop + rowsEl.clientHeight > rowsEl.scrollHeight - 200) more(); });
  rowsEl.addEventListener('dragstart', (ev) => {
    const r = ev.target.closest?.('.fl-row'), e = r && byName.get(r.dataset.name);
    if (!e) return ev.preventDefault();
    if (!marks.marked.has(e.name)) setMark(e.name, {});
    dragRows(ev, server.id, items([...marks.marked]).filter((x) => !x.isLink));
  });

  if (o.onDrop) {
    dropZone(node, (target) => {
      const r = target.closest?.('.fl-row.dir'), folder = r && byName.has(r.dataset.name) ? joinPath(path, r.dataset.name) : path, conn = server.id;
      return { kind: 'folder', conn, server: server.name, folder, writes: o.writes?.() !== false, run: (plan, source, dt) => o.onDrop(plan, source, dt, { conn, folder }) };
    });
  }

  paintHead();
  return {
    node,
    /** The folder that stands here was really read. */
    ready: () => !!path && !remembered,
    /** Reads the folder again, or goes to another one. */
    load: (to) => load(typeof to === 'string' ? to : path),
    server: () => server,
    path: () => path,
    setServer(next, folder = '') { server = next; remembered = true; path = folder; entries = []; byName = new Map(); clearMarks(); paintHead(); return load(folder); },
    rename(next) { server = next; paintHead(); },
  };
}
