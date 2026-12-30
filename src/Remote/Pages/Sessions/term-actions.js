/* =====================================================================
 * What the menu of the terminal asks of the page (docs/DECISIONS.md 43), in one place, so it can point at the files panel's own functions later: whether a path is there (the list door), downloading, showing
 * a folder, copying to another server (file-copy.js), pinning, and putting a text into another open terminal of this browser. Tests: tests/frontend/session/term-actions.test.mjs.
 * ===================================================================== */
import { t } from './i18n.js';
import { createFileCopy } from './file-copy.js';
import { askPatiently, filesUrl } from './files-logic.js';
import { confirmSheet } from './session-core.js';
import { insertLine } from './term-menu-model.js';
import { createZipWatch } from './zip-watch.js';

const SERVERS = '/api/remote/file-servers';
const parentOf = (abs) => abs.slice(0, Math.max(1, abs.lastIndexOf('/')));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * @param {{conn: string, person: string, view: () => object|null, say: (text: string, ms?: number) => void, showFolder: (folder: string|null) => void,
 *   pins: {add: (text: string) => Promise<{ok: boolean, code?: string}>}, peers: {list: () => object[], ask: () => Promise<void>, put: (key: string, message: object) => void},
 *   secret: (text: string) => void, fetch?: Function, copy?: object, confirm?: Function, save?: (url: string) => void, zip?: (url: string) => string, pause?: number}} o
 * secret(text): called before a text is put into this terminal (it keeps a password out of the history).
 */
export function createTermActions(o) {
  const doFetch = o.fetch || ((...a) => fetch(...a));
  const confirm = o.confirm || confirmSheet;
  const save = o.save || ((url) => { const a = document.createElement('a'); a.href = url; a.download = ''; a.rel = 'noopener'; document.body.append(a); a.click(); a.remove(); });
  const zip = o.zip || createZipWatch({ say: o.say, fetch: doFetch });          // a folder comes as a ZIP: what it left out is told (zip-watch.js)
  let servers = null;

  async function getJson(url, ms) {
    const r = await doFetch(url, { headers: { 'X-Base': '1' }, signal: AbortSignal.timeout(ms) });
    return r.ok ? r.json() : null;
  }

  /** Whether a path is there: { abs, isDir, isLink } or null. Asked as the file list asks: the folder is listed and the name looked up. */
  async function stat(path) {
    const slash = path.lastIndexOf('/');
    const parent = slash < 0 ? '' : path.slice(0, slash) || '/';
    const r = await askPatiently(filesUrl(o.conn, 'list', path === '' ? '' : parent), { ask: doFetch, pause: o.pause });
    const list = r && r.status === 200 ? r.data : null;
    if (!list) return null;
    if (path === '') return { abs: list.path, isDir: true, isLink: false };
    const name = path.slice(slash + 1), e = list.entries.find((x) => x.name === name);
    return e ? { abs: list.path.replace(/\/$/, '') + '/' + name, isDir: !!e.isDirectory, isLink: !!e.isLink } : null;
  }

  /** The other SSH connections a file can go to; none when writing is off or the server has no such list. */
  function serverList() {
    servers ||= getJson(SERVERS, 45000).then((d) => {
      if (!d) { servers = null; return []; }
      return d.writes === false ? [] : d.servers.filter((s) => s.id !== o.conn).map((s) => ({ id: s.id, name: s.name }));
    }, () => { servers = null; return []; });
    return servers;
  }

  async function copyTo(id, target) {
    const copy = o.copy || createFileCopy();
    const server = (await serverList()).find((s) => s.id === id);
    if (!server) return;
    const names = { name: target.name, server: server.name };
    const order = { from: o.conn, path: target.stat.abs, to: id, folder: '' };          // the home folder of the other computer
    let started = await copy.copy(order);
    if (!started.ok && started.code === 'files.exists') {
      if (!(await confirm({ title: t('rs.js.tm.exists', names), yes: t('rs.js.tm.keep_both'), no: t('rs.js.cancel') }))) return;
      started = await copy.copy({ ...order, conflict: 'keepBoth' });
    }
    if (!started.ok) return o.say(started.text, 6000);
    o.say(t('rs.js.tm.copying', names), 4000);
    for (let lost = 0; lost < 5;) {
      await wait(o.pause ?? 800);
      const s = await copy.state(started.id);
      if (!s.ok) { lost++; continue; }
      lost = 0;
      if (s.state === 'running') continue;
      return o.say(s.state === 'done' ? t('rs.js.tm.copied', names) : s.errorText || t('rs.js.tm.copy_stopped', names), 6000);
    }
    o.say(t('rs.js.tm.copy_unknown', names), 6000);
  }

  async function pin(text) {
    const r = await o.pins.add(text);
    o.say(t(r.ok ? 'rs.js.clip_pin_done' : r.code === 'pins.full' ? 'rs.err.pins.full' : r.code === 'too_long' ? 'rs.js.clip_pin_long' : 'rs.js.clip_pin_failed'), 4000);
  }

  return {
    stat, copyTo, pin,
    servers: serverList,
    download: (target) => { const url = filesUrl(o.conn, target.stat.isDir ? 'zip' : 'get', target.stat.abs); save(target.stat.isDir ? zip(url) : url); },
    show: (target) => o.showFolder(target.stat.isDir && !target.stat.isLink ? target.stat.abs : parentOf(target.stat.abs)),
    files: () => o.showFolder(o.view()?.cwd || null),
    /** The other terminals of this browser that answer now. */
    async terminals() {
      await o.peers.ask();
      return o.peers.list().filter((p) => !p.self && p.href.split('?')[0].endsWith('/terminal')).map((p) => ({ key: p.key, name: p.name }));
    },
    insert(key, text) {
      const line = insertLine(text), peer = o.peers.list().find((p) => p.key === key);
      if (!line || !peer) return;
      o.peers.put(key, { person: o.person, text: line });
      o.say(t('rs.js.tm.sent', { name: peer.name }), 3000);
    },
    /** A text another page of this browser sends: it goes into the line and is never run. */
    receive(message) {
      if (!message || message.person !== o.person || typeof message.text !== 'string') return false;
      const view = o.view(), line = insertLine(message.text);
      if (!line || !view || !view.connected) return false;
      // without bracketed paste a full-screen program would take the letters as commands
      if (view.term?.buffer.active.type === 'alternate' && !view.term.modes.bracketedPasteMode) { o.say(t('rs.js.tm.not_taken'), 4000); return false; }
      o.secret(line);
      view.paste(line);
      o.say(t('rs.js.tm.received'), 3000);
      return true;
    },
  };
}
