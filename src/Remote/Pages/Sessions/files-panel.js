/* =====================================================================
 * The files of a terminal session, in the side panel (side-panel.js; docs/DECISIONS.md 42): one list, or two on a wide computer panel (this session's server and one the person chooses), copying and uploading with the transfers at
 * the bottom, the question about a taken name, and what a drop on a list or on the terminal does. The server does the work (file-copy.js and the doors); names and paths are foreign data: textContent only.
 * The last choice of the second server and the folder of each server are remembered on this device, by id.
 * ===================================================================== */
import { t } from './i18n.js';
import { el } from './session-core.js';
import { icon } from './sicons.js';
import { copyToDevice } from './clipperm.js';
import { quotePaths } from './term-paste.js';
import { filesFromTransfer } from './clip-send.js';
import { createFileCopy } from './file-copy.js';
import { createFileList } from './file-list.js';
import { openMenu, pickFolder } from './file-menu.js';
import { createProgress } from './file-progress.js';
import { createTransfers } from './file-transfers.js';
import { askExists } from './file-ask.js';
import { filesUrl, joinPath, planUpload } from './files-logic.js';

const KEPT = 'rs.files';

/** A door of the app; longer than the usual one, as it signs in on another computer first. */
async function ask(method, url, body) {
  try {
    const r = await fetch(url, { method, headers: { 'X-Base': '1', 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(45000), body: body ? JSON.stringify(body) : undefined });
    return { ok: r.ok, data: await r.json().catch(() => ({})) };
  } catch { return { ok: false, data: {} }; }
}

export function readKept(storage) {
  let v = null;
  try { v = JSON.parse(storage.getItem(KEPT) || 'null'); } catch { /* none */ }
  return { two: v?.two === true, right: typeof v?.right === 'string' ? v.right : '', folders: v?.folders && typeof v.folders === 'object' ? v.folders : {} };
}

/**
 * @param {{sheet: object, connId: string, name: string, phone: () => boolean, setWide: (on: boolean) => void, say: (text: string) => void, onFiles?: () => void}} o  sheet: a handle of side-panel.js.
 * Returns { show(), go(folder), hidden(), relayout(), terminalTarget(view) }.
 */
export function createFilesPanel(o) {
  const kept = readKept(localStorage);
  const remember = () => { try { localStorage.setItem(KEPT, JSON.stringify(kept)); } catch { /* this page only */ } };
  const here = { id: o.connId, name: o.name, folder: '' };
  let servers = [], writes = true, loaded = false, fetching = null;

  const client = createFileCopy();
  const askBox = el('div', 'f-asks');
  /** The question stands in the panel; when the panel cannot open (a form in it has changes), it is a dialog. */
  const question = (info) => askExists({ ...info, host: o.sheet.open() ? askBox : null });
  const transfers = createTransfers({
    client, say: t, ask: question, store: sessionStorage, hidden: () => document.hidden,
    makeFolder: async (input) => {
      const r = await ask('POST', '/api/remote/folder', input);
      return r.ok ? { ok: true, name: r.data.name, path: r.data.path } : { ok: false, code: r.data.error || 'files.unreachable', name: r.data.fields?.name, text: t('rs.err.' + (r.data.error || 'files.unreachable')) };
    },
    onChange: () => { progress.paint(); o.sheet.setBadge(transfers.running()); },
    onDone: (task) => { for (const l of [left, right]) if (l && l.server().id === task.to && l.path() === task.folder) l.load(); },
  });
  const progress = createProgress(transfers);
  addEventListener('beforeunload', (e) => { if (transfers.uploading()) { e.preventDefault(); e.returnValue = ''; } });          // an upload needs the page; a copy goes on in the server

  const body = el('div', 'fpanel'), listsEl = el('div', 'fp-lists');
  const off = el('p', 'fp-off', t('rs.js.f.writes_off')); off.hidden = true;          // the entries for copying are missing then: say why, and where it is switched on
  body.append(listsEl, off, askBox, progress.node);
  o.sheet.setBody(body);

  function loadServers() {
    fetching ||= ask('GET', '/api/remote/file-servers').then((r) => {
      fetching = null;
      if (!r.ok || !Array.isArray(r.data.servers)) return;
      servers = r.data.servers; writes = r.data.writes !== false; loaded = true;
      const me = servers.find((s) => s.id === here.id);
      if (me) here.name = me.name;
      for (const b of body.querySelectorAll('.fp-upload')) b.hidden = !writes;
      off.hidden = writes;
      if (o.sheet.isOpen()) layout();
      paintRight();
    });
    return fetching;
  }
  const others = (id) => servers.filter((s) => s.id !== id);
  const folderOf = (id) => (typeof kept.folders[id] === 'string' ? kept.folders[id] : '');

  /* ---------- what the lists ask for ---------- */
  const startCopy = (items, from, server, folder) => transfers.copy(items.filter((i) => !i.isLink), from, server, folder);

  function uploadDropped(dt, to, folder) {
    filesFromTransfer(dt).then(({ items, skipped }) => upload(items, skipped, to, folder));          // the entries are read while the drop is handled
  }
  function upload(items, skipped, to, folder) {
    if (skipped.length) o.say(t('rs.js.send.unreadable', { list: skipped.slice(0, 2).join(', ') }));
    const plan = planUpload(items);
    if (plan.problem) return o.say(t('rs.js.f.drop_' + plan.problem, { name: plan.name }));
    const tops = [...new Set(items.map((i) => i.path.split('/')[0]))];
    transfers.upload(plan, to, folder, tops.length === 1 ? tops[0] : t('rs.js.f.n_items', { n: tops.length }));
  }
  function chooseUpload(list) {
    const input = Object.assign(el('input'), { type: 'file', multiple: true, hidden: true });
    document.body.append(input);
    input.addEventListener('change', () => { const files = [...input.files]; input.remove(); upload(files.map((f) => ({ path: f.name, file: f })), [], list.server().id, list.path()); });
    input.addEventListener('cancel', () => input.remove());
    input.click();
  }
  function onDrop(plan, source, dt, target) {
    if (plan.action === 'upload') return uploadDropped(dt, target.conn, target.folder);
    if (plan.action === 'copy') startCopy(source.items, source.conn, target.conn, target.folder);
  }

  async function download(item) {
    const a = el('a'); a.href = filesUrl(item.conn, item.isDirectory ? 'zip' : 'get', item.path); a.download = ''; a.rel = 'noopener';
    document.body.append(a); a.click(); a.remove();
  }
  function menu(list, items, anchor) {
    const from = list.server().id, single = items.length === 1 ? items[0] : null, copyable = items.filter((i) => !i.isLink), rows = [];
    if (single && !single.isLink) rows.push({ icon: 'download', label: t(single.isDirectory ? 'rs.js.files_zip' : 'rs.js.files_download'), run: () => download({ ...single, conn: from }) });
    if (copyable.length && writes) {
      for (const s of others(from)) rows.push({ icon: 'monitor', label: t('rs.js.f.copy_on', { name: s.name }), sub: folderOf(s.id) || t('rs.js.f.home'), run: () => startCopy(copyable, from, s.id, folderOf(s.id)) });
      if (servers.length) {
        rows.push({
          icon: 'copy', label: t('rs.js.f.copy_to'),
          run: async () => {
            const start = others(from)[0] || servers[0];
            const to = await pickFolder({ title: t('rs.js.f.copy_to'), servers, start, folderOf });
            if (to) startCopy(copyable, from, to.server.id, to.folder);
          },
        });
      }
    }
    if (single) {
      rows.push({ icon: 'copy', label: t('rs.js.f.copy_path'), run: async () => o.say(t((await copyToDevice(single.path)).ok ? 'rs.js.f.path_copied' : 'rs.js.f.path_not_copied')) });
    }
    if (from === here.id && o.terminal) {
      const line = quotePaths(items.map((i) => i.path));
      if (line) rows.push({ icon: 'terminal', label: t('rs.js.f.path_terminal'), run: () => { o.terminal()?.paste(line); o.sheet.done(); } });
    }
    if (rows.length) openMenu({ title: single ? single.name : t('rs.js.f.n_items', { n: items.length }), rows, anchor, phone: o.phone() });
  }

  /* ---------- the lists ---------- */
  const uploadButton = (get) => {
    const b = el('button', 'btn ghost icon-only fl-tool fp-upload'); b.type = 'button'; b.title = t('rs.js.f.upload'); b.setAttribute('aria-label', t('rs.js.f.upload'));
    b.hidden = !writes; b.append(icon('upload')); b.addEventListener('click', () => chooseUpload(get()));
    return b;
  };
  const mouse = () => !o.phone() && !matchMedia('(pointer: coarse)').matches;          // not a finger: a browser that names no pointer still drags
  const two = el('button', 'btn sm fp-two'); two.type = 'button'; two.addEventListener('click', () => { kept.two = !kept.two; remember(); layout(); });
  let right = null, chosen = false, next = null;

  function makeList(server, folder, more = {}) {
    let list = null;
    const actions = [uploadButton(() => list), ...(more.actions || [])];
    list = createFileList({
      server, folder, mouse, actions, writes: () => writes, onName: more.onName, onDrop,
      onMenu: (items, anchor) => menu(list, items, anchor),
      onFolder: (path) => { kept.folders[list.server().id] = path; remember(); },
    });
    return list;
  }
  o.sheet.setActions(two);          // in the head of the panel: the lists keep their room for the server's name
  const left = makeList(here, folderOf(here.id));

  function paintRight() {
    if (!right) return;
    const list = others(here.id);
    const s = list.find((x) => x.id === kept.right) || list[0];
    if (!s) { right.node.hidden = true; return; }
    right.node.hidden = false;
    if (!chosen || right.server().id !== s.id) { chosen = true; right.setServer(s, folderOf(s.id)); } else right.rename(s);
  }
  function chooseRight(anchor) {
    openMenu({ title: t('rs.js.f.server'), anchor, phone: o.phone(), rows: others(here.id).map((s) => ({ icon: 'monitor', label: s.name, sub: s.folder, run: () => { kept.right = s.id; remember(); paintRight(); } })) });
  }
  /** One list or two: two only on a computer. The second is made when it is first shown. */
  function layout() {
    const none = loaded && !others(here.id).length;          // no second SSH connection: nothing to show beside it
    const on = kept.two && !none && !o.phone() && o.sheet.isOpen();
    two.hidden = o.phone() || none;
    two.textContent = t(on ? 'rs.js.f.one_list' : 'rs.js.f.two_lists');
    two.setAttribute('aria-pressed', String(on));
    if (on && !right) { right = makeList({ id: '', name: t('rs.js.f.server') }, '', { onName: chooseRight }); right.node.hidden = true; listsEl.append(right.node); chosen = false; paintRight(); }
    else if (!on && right) { right.node.remove(); right = null; }
    if (o.sheet.isOpen()) o.setWide(on);
  }
  listsEl.append(left.node);
  transfers.resume();

  return {
    /** Opens the panel with this session's list in a folder (null: where it is). One question, not one for the opening and one for the folder. */
    go(folder) { if (o.sheet.isOpen()) { left.load(folder); return; } next = folder; o.sheet.open(); next = null; },
    /** The panel was opened. */
    show() { layout(); left.load(next); if (right && chosen) right.load(); loadServers(); },
    hidden() { if (transfers.running()) o.say(t('rs.js.f.goes_on')); },
    /** The page changed between a phone's and a computer's layout. */
    relayout() { if (o.sheet.isOpen()) layout(); },
    /** The terminal as a drop target (file-drag.js): the files go into its current folder and their paths are typed; from its own server only the path is typed. */
    terminalTarget(view) {
      if (!view) return null;
      if (!loaded) loadServers();
      const cwd = view.cwd || '';
      return {
        kind: 'terminal', conn: here.id, server: here.name, folder: cwd, writes,
        run: async (plan, source) => {
          if (plan.action === 'type') { const line = quotePaths(source.items.map((i) => i.path)); if (line) view.paste(line); view.focus(); return; }
          let folder = cwd;
          if (!folder) { const r = await ask('GET', filesUrl(here.id, 'list', '')); if (!r.ok) return o.say(t('rs.js.files_failed')); folder = r.data.path; }
          for (const task of await startCopy(source.items, source.conn, here.id, folder)) {
            const line = task.state === 'done' && quotePaths([joinPath(folder, task.placed)]);
            if (line) view.paste(line);
          }
        },
      };
    },
  };
}
