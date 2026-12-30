/* =====================================================================
 * The files of a session, in the menu "Files" (side-panel.js; docs/DECISIONS.md 42 and 50): this device beside the computer, copying and uploading with the transfers at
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
import { filesUrl, fmtSize, joinPath, planUpload } from './files-logic.js';
import { createDeviceSide } from './file-device.js';
import { sign } from './session-signs.js';
import { createZipWatch } from './zip-watch.js';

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
  const here = { id: o.desktop ? '' : o.connId, name: o.name, folder: '' };
  let servers = [], writes = true, loaded = false, fetching = null;

  const client = createFileCopy();
  const zipWatch = createZipWatch({ say: o.say });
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
    onDone: (task) => { if (task.state === 'done') arrived(task.name, servers.find((x) => x.id === task.to)?.name || o.name, task.totalBytes || task.bytes); for (const l of [left]) if (l && l.server().id === task.to && l.path() === task.folder) l.load(); },
  });
  const progress = createProgress(transfers);
  addEventListener('beforeunload', (e) => { if (transfers.uploading()) { e.preventDefault(); e.returnValue = ''; } });          // an upload needs the page; a copy goes on in the server

  const body = el('div', 'fpanel fm'), listsEl = el('div', 'f2'), side = el('div', 'fsw'), buttons = el('div', 'fb'), past = el('div', 'ftr');
  const linkButton = (name, label, href) => { const a = el('a', 'mb'); a.href = href; a.target = '_blank'; a.rel = 'noopener'; a.append(sign(name), document.createTextNode(t(label))); return a; };
  const off = el('div', 'fp-off'); off.hidden = true;
  {
    // whoever may change the installation switches it on here; everybody else reads who can
    const words = el('span', '', t(o.admin ? 'rs.js.fm.writes_off_mine' : 'rs.js.f.writes_off')); off.append(words);
    if (o.admin) { const b = el('button', 'mb', t('rs.js.fm.switch_on')); b.type = 'button'; b.addEventListener('click', async () => { b.disabled = true; const r = await ask('POST', '/api/remote/allow-upload', {}); b.disabled = false; if (r.ok) loadServers(); else o.say(t('rs.js.set_failed')); }); off.append(b); }
  }          // the entries for copying are missing then: say why, and where it is switched on
  body.append(side, listsEl, off, askBox, progress.node, past, buttons);
  o.sheet.setBody(body);

  /* ---------- this device beside the computer (the approved drawing): both on a wide menu, one at a time on a phone ---------- */
  let shown = 'here';
  /** The files the person picks on this device, with their paths inside a chosen folder. */
  const pick = (folder) => new Promise((give) => {
    const input = Object.assign(el('input'), { type: 'file', multiple: true, hidden: true }); if (folder) input.webkitdirectory = true;
    const done = (list) => { input.remove(); give(list); };
    input.addEventListener('change', () => done([...input.files].map((f) => ({ path: f.webkitRelativePath || f.name, file: f }))));
    input.addEventListener('cancel', () => done([]));
    document.body.append(input); input.click();
  });
  /** To the folder that is open on the computer; without a list of its files into its clipboard (a desktop no SSH connection reaches). */
  function sendItems(items) {
    if (!items.length) return;
    if (here.id && writes && left.ready()) upload(items, [], here.id, left.path()); else if (o.clip) { o.clip(items); } else o.say(t('rs.js.f.writes_off'));
  }
  const device = createDeviceSide({ phone: o.phone, to: () => here.name, send: sendItems, pick });
  let photo = null;
  const action = (name, label, run) => { const b = el('button', 'mb'); b.type = 'button'; b.append(sign(name), document.createTextNode(t(label))); b.addEventListener('click', run); return b; };
  buttons.append(action('upload', 'rs.js.sm.send_file', async () => sendItems(await pick(false))), action('folder', 'rs.js.sm.send_folder', async () => sendItems(await pick(true))), ...(o.photo ? [photo = action('image', 'rs.js.l_photo_send', o.photo)] : []));
  function paintSide() {
    side.hidden = !o.phone(); if (photo) photo.hidden = !o.phone();
    side.replaceChildren(...[['here', t(o.phone() ? 'rs.js.fm.phone' : 'rs.js.fm.device')], ['there', o.name]].map(([id, words]) => {
      const b = el('button', shown === id ? 'on' : '', words); b.type = 'button'; b.setAttribute('aria-pressed', String(shown === id)); b.addEventListener('click', () => { shown = id; paintSide(); }); return b;
    }));
    device.node.classList.toggle('show', shown === 'here'); there.classList.toggle('show', shown === 'there');
  }
  /** The last three that arrived, below what is on its way. */
  const done = [];
  function paintPast() {
    past.replaceChildren(...done.slice(0, 3).map((x) => { const r = el('div', 'fx past'); r.append(sign('check'), el('span', 'cut grow', x.name), el('small', '', `${x.where}${x.bytes ? ' · ' + fmtSize(x.bytes) : ''}`)); return r; }));
  }
  /** What goes into the clipboard of a desktop (remote-send.js) stands here too while it is on its way: { text, share, cancel } or null. */
  const clip = el('div', 'fx'); clip.hidden = true; body.insertBefore(clip, past);
  function clipping(x) {
    clip.hidden = !x; if (!x) { clip.replaceChildren(); return; }
    const words = el('div', 'grow'), bar = el('div', 'xbar'), fill = el('i'), stop = el('button', 'xib'); fill.style.width = Math.round((x.share || 0) * 100) + '%'; bar.append(fill);
    words.append(el('div', 'fn cut', x.text), bar); stop.type = 'button'; stop.setAttribute('aria-label', t('rs.js.cancel')); stop.append(sign('x')); stop.addEventListener('click', () => x.cancel?.());
    clip.replaceChildren(sign('upload'), words, stop);
  }
  const arrived = (name, where, bytes) => { done.unshift({ name, where, bytes }); done.length = Math.min(done.length, 3); paintPast(); };

  function loadServers() {
    fetching ||= ask('GET', '/api/remote/file-servers?connection=' + encodeURIComponent(o.connId)).then((r) => {
      fetching = null;
      if (!r.ok || !Array.isArray(r.data.servers)) return;
      servers = r.data.servers; writes = r.data.writes !== false; loaded = true;
      if (!here.id && r.data.here) { here.id = r.data.here; left.setServer(here, folderOf(here.id)); }          // the files of a desktop: over the SSH connection to the same computer
      noList.hidden = !!here.id; left.node.hidden = !here.id;
      for (const b of body.querySelectorAll('.fp-upload')) b.hidden = !writes;
      off.hidden = writes || !!o.clip;          // a desktop has its clipboard for it
      if (o.sheet.isOpen()) layout();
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

  /** saved() when what was asked for is on its way to this device: a file at once, a folder only once its ZIP was made (a refused one is no arrival). */
  async function download(item, saved) {
    const url = filesUrl(item.conn, item.isDirectory ? 'zip' : 'get', item.path);
    const a = el('a'); a.href = item.isDirectory ? zipWatch(url, saved) : url; a.download = ''; a.rel = 'noopener';
    document.body.append(a); a.click(); a.remove();
    if (!item.isDirectory) saved?.();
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
  let next = null;

  function makeList(server, folder, more = {}) {
    let list = null;
    const actions = [uploadButton(() => list), ...(more.actions || [])];
    list = createFileList({
      server, folder, mouse, actions, writes: () => writes, onName: more.onName, onDrop,
      onProblem: (code, at) => (code === 'files.host_key' ? linkButton('term', 'rs.js.fm.open_terminal', `/session/${encodeURIComponent(at.id)}/terminal`) : null),
      onMenu: (items, anchor) => menu(list, items, anchor), onFetch: (item) => { download({ ...item, conn: list.server().id }, () => arrived(item.name + (item.isDirectory ? '.zip' : ''), t(o.phone() ? 'rs.js.fm.phone' : 'rs.js.fm.device'), item.isDirectory ? 0 : item.size)); },
      onFolder: (path) => { kept.folders[list.server().id] = path; remember(); },
    });
    return list;
  }
  const left = makeList(here, folderOf(here.id), { onName: chooseServer });
  const there = el('div', 'fc'), noList = el('div', 'fce');
  { const words = el('p', '', t('rs.js.fm.no_list')), link = el('a', 'mb', t('rs.js.fm.add_terminal')); link.href = '/connections/new?start=1'; link.target = '_blank'; link.rel = 'noopener'; noList.append(words, link); noList.hidden = !!here.id; }
  left.node.hidden = !here.id; there.append(left.node, noList);

  /** Another computer of the person on this side: its files are copied from server to server (the menu of a row). */
  function chooseServer(anchor) {
    if (servers.length < 2) return;
    openMenu({ title: t('rs.js.f.server'), anchor, phone: o.phone(), rows: servers.map((s) => ({ icon: 'monitor', label: s.name, sub: s.folder, run: () => { left.setServer(s, folderOf(s.id)); } })) });
  }
  function layout() { device.paint(); paintSide(); paintPast(); }
  listsEl.append(device.node, there);
  transfers.resume();

  return {
    /** Opens the panel with this session's list in a folder (null: where it is). One question, not one for the opening and one for the folder. */
    go(folder) { if (o.sheet.isOpen()) { left.load(folder); return; } next = folder; o.sheet.open(); next = null; },
    /** The panel was opened. */
    show() { o.setWide(!o.phone()); layout(); if (here.id) left.load(next); loadServers(); },
    /** Something came or went by another way (the clipboard of a desktop): it stands with the others. */
    arrived, clipping,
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
