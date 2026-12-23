/* =====================================================================
 * The file lists without any DOM (docs/DECISIONS.md 42; tests/frontend/session/files-logic.test.mjs): paths and their parts, marking rows, what a drop means for each source and target, the folders and files of a dropped
 * folder within the server's limits, and the text of a running transfer. Nothing here is a boundary: the server checks every path and limit again.
 * ===================================================================== */
import { fmtNumber } from './i18n.js';

/** The type of a drag of rows inside this page, so it never counts as files of the computer. */
export const DRAG_TYPE = 'application/x-remote-files';
/** The limits of the server (SftpPaths, SshUploadRules): entries and depth of one folder, bytes of one file. */
export const MAX_ENTRIES = 5000, MAX_DEPTH = 24, MAX_FILE = 2 * 1024 ** 3;
/** Rows drawn at once; the rest follows when the person scrolls there. */
export const CHUNK_ROWS = 300;

export function fmtSize(n) {
  if (!Number.isFinite(n) || n < 0) return '';
  if (n < 1024) return n + ' B';
  const units = ['KB', 'MB', 'GB', 'TB']; let v = n / 1024, i = 0;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  return fmtNumber(v, v < 10 ? 1 : 0) + ' ' + units[i];
}

/** The address of one operation of the door (the path goes in the query, encoded). */
export const filesUrl = (connId, op, path) => `/api/remote/sftp/${encodeURIComponent(connId)}?op=${op}&path=${encodeURIComponent(path || '')}`;

export const joinPath = (folder, name) => String(folder).replace(/\/+$/, '') + '/' + name;
export function parentOf(path) {
  const p = String(path).replace(/\/+$/, '');
  return p ? p.slice(0, Math.max(1, p.lastIndexOf('/'))) : null;
}
/** A folder as pressable parts: [{ name: '/', path: '/' }, { name: 'home', path: '/home' }, …]. */
export function pathParts(path) {
  const parts = [{ name: '/', path: '/' }];
  let at = '';
  for (const name of String(path || '').split('/').filter(Boolean)) { at += '/' + name; parts.push({ name, path: at }); }
  return parts;
}

/**
 * Marking rows. state: { marked: Set of names, anchor }; order: the names as shown. A plain press marks one, Ctrl adds or takes away, Shift marks from the anchor to here.
 */
export function mark(state, order, name, { ctrl = false, shift = false } = {}) {
  const from = shift && state.anchor !== null ? order.indexOf(state.anchor) : -1, to = order.indexOf(name);
  if (from >= 0 && to >= 0) {
    const range = order.slice(Math.min(from, to), Math.max(from, to) + 1);
    return { marked: new Set(ctrl ? [...state.marked, ...range] : range), anchor: state.anchor };
  }
  if (ctrl) {
    const marked = new Set(state.marked);
    if (!marked.delete(name)) marked.add(name);
    return { marked, anchor: name };
  }
  return { marked: new Set([name]), anchor: name };
}
export const noMarks = () => ({ marked: new Set(), anchor: null });

/** The value of DownloadURL (Chromium: dropping on the desktop downloads it): "mime:name:address". A colon or a control character would end the name early. */
export function downloadUrl(origin, connId, path, name, isDirectory) {
  const clean = String(name).replace(/[\u0000-\u001f\u007f:/\\]/g, '_');
  return `${isDirectory ? 'application/zip' : 'application/octet-stream'}:${clean}${isDirectory ? '.zip' : ''}:${origin}${filesUrl(connId, isDirectory ? 'zip' : 'get', path)}`;
}

/**
 * What a drop means. source: { kind: 'rows', conn, items: [{ path, isDirectory }] } (rows of a list of this page) or { kind: 'own' } (files of the computer).
 * target: { kind: 'folder' (a list or a folder in it) | 'terminal' | 'picture', conn, folder }. writes: the administrator allows writing.
 * Returns { ok: true, action: 'copy' | 'copy-type' | 'type' | 'upload' | 'pass' } or { ok: false, why: 'off' | 'same' | 'itself' }; 'pass' leaves the drop to the terminal or picture, as before.
 */
export function dropPlan(source, target, writes = true) {
  const no = (why) => ({ ok: false, why }), yes = (action) => ({ ok: true, action });
  if (source.kind === 'own') {
    if (target.kind === 'picture') return yes('pass');
    if (!writes) return no('off');
    return yes(target.kind === 'terminal' ? 'pass' : 'upload');
  }
  if (target.kind === 'picture') return no('same');          // a picture session has no list to drag from
  const same = source.conn === target.conn;
  if (target.kind === 'terminal') return same ? yes('type') : writes ? yes('copy-type') : no('off');
  if (!writes) return no('off');
  if (same) {
    if (source.items.some((i) => i.isDirectory && (target.folder === i.path || target.folder.startsWith(i.path + '/')))) return no('itself');
    if (source.items.every((i) => parentOf(i.path) === target.folder)) return no('same');
  }
  return yes('copy');
}

/**
 * A dropped or chosen set of files and folders (filesFromTransfer of clip-send.js: [{ path: 'a/b.txt', file } | { path: 'a/empty', dir: true }]) as what the server can take, folder by folder:
 * { folders: ['a', 'a/b'] (parents first), files: [{ path, folder: 'a/b' | '', name, file }], bytes, problem: '' | 'too_many' | 'too_deep' | 'too_big' | 'empty', name }.
 */
export function planUpload(items) {
  const folders = new Set(), files = [];
  let bytes = 0;
  const fail = (problem, name = '') => ({ folders: [], files: [], bytes: 0, problem, name });
  for (const item of items) {
    const parts = String(item.path).split('/').filter(Boolean);
    if (!parts.length) continue;
    const down = item.dir ? parts.length : parts.length - 1;
    if (down > MAX_DEPTH) return fail('too_deep', parts.at(-1));
    for (let i = 1; i <= down; i++) folders.add(parts.slice(0, i).join('/'));
    if (!item.dir) {
      if (item.file.size > MAX_FILE) return fail('too_big', parts.at(-1));
      files.push({ path: parts.join('/'), folder: parts.slice(0, -1).join('/'), name: parts.at(-1), file: item.file });
      bytes += item.file.size;
    }
    if (files.length + folders.size > MAX_ENTRIES) return fail('too_many');
  }
  if (!files.length && !folders.size) return fail('empty');
  return { folders: [...folders].sort((a, b) => a.split('/').length - b.split('/').length), files, bytes, problem: '', name: '' };
}

/** "name (2).ext", as the server numbers (CopyNames.Numbered), for the upload through the terminal. */
export function numbered(name, n) {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? `${name.slice(0, dot)} (${n})${name.slice(dot)}` : `${name} (${n})`;
}

/** The line under a running transfer: "3 of 12 files, 40 MB of 2.1 GB". say: the texts. */
export function progressText(task, say) {
  if (task.state === 'waiting') return say('rs.js.f.waiting');
  if (task.totalFiles === null || task.totalBytes === null) return say('rs.js.f.looking');
  const bytes = say('rs.js.f.bytes', { done: fmtSize(task.bytes), total: fmtSize(task.totalBytes) });
  return task.totalFiles > 1 ? `${say('rs.js.f.files', { done: task.files, total: task.totalFiles })}, ${bytes}` : bytes;
}

/** The share done, 0 to 100. */
export function percent(task) {
  if (!task.totalBytes) return task.totalFiles ? Math.min(100, Math.round(100 * task.files / task.totalFiles)) : 0;
  return Math.min(100, Math.round(100 * task.bytes / task.totalBytes));
}

/** The one line at the end. */
export function resultText(task, say) {
  const lines = [task.state === 'done' ? say('rs.js.f.done') : task.state === 'cancelled' ? say('rs.js.f.cancelled') : task.state === 'skipped' ? say('rs.js.f.skipped_one') : task.error || say('rs.js.f.failed')];
  if (task.errorName && task.state === 'failed') lines.push(task.errorName);
  if (task.skipped) lines.push(say('rs.js.f.skipped', { n: task.skipped }));
  if (task.links) lines.push(say('rs.js.f.links', { n: task.links }));
  if (task.partLeft) lines.push(say('rs.js.f.part_left', { name: task.partLeft }));
  return lines.join(', ');
}

/**
 * Reads from the file door; when the person's few places there are taken (429: another list, a menu asking, a copy starting), it waits a moment and asks again instead of showing that.
 * Resolves { status, data } (status 0: no answer), or null when the signal was aborted (a newer question took its place).
 */
export async function askPatiently(url, { signal, tries = 8, pause = 600, ask = (...a) => fetch(...a), wait = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  for (let n = 1; ; n++) {
    try {
      const limit = AbortSignal.timeout(30000);
      const r = await ask(url, { headers: { 'X-Base': '1' }, signal: signal ? AbortSignal.any([signal, limit]) : limit });
      if (r.status !== 429 || n >= tries) return { status: r.status, data: await r.json().catch(() => ({})) };
    } catch { return signal?.aborted ? null : { status: 0, data: {} }; }
    await wait(pause);
    if (signal?.aborted) return null;
  }
}
