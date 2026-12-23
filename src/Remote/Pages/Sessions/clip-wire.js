/* =====================================================================
 * What feeds the clipboard history of a session page and what the one paste does (docs/DECISIONS.md 39); no DOM (tests/frontend/session/clip-wire.test.mjs). The page gives in what it can do with the machine;
 * clip-sheet.js draws the panel and clip-page.js puts all of it together.
 * ===================================================================== */
import { plan, afterUpload } from './clip-paste.js';
import { topLevel } from './clip-incoming.js';

/** A text the person has just sent comes back from the machine's clipboard: within this time it is not a copy of the machine. */
export const ECHO_MS = 5000;
const DEVICE = Object.freeze({ conn: '', name: '', kind: 'device' });

/**
 * @param {{history: object, conn: string, name: string, kind: 'rdp'|'vnc'|'ssh', say: (why:string)=>void, ask: (text:string, run:()=>void)=>void, thumbnail?: (blob:Blob)=>Promise<Blob|null>, now?: () => number,
 *   actions: {target: () => ({kind:'terminal'|'picture', conn:string, bracketed?:boolean}|null), type?: (text:string)=>void, clipboard?: (text:string)=>string, image?: (blob:Blob, name:string)=>void,
 *     offered?: (ref:string)=>boolean, pasteKey?: ()=>void, upload?: (blob:Blob, name:string)=>Promise<string[]|null>, secret?: ()=>boolean}}} o
 * secret(): the line of the terminal asks for a password now: what is sent then never enters the history (docs/DECISIONS.md 43).
 * say(why): why is the word of a `none` of the plan, or 'offline' | 'toolong' of the machine's clipboard. offered(ref): the machine's clipboard still holds these files.
 */
export function createClipWire(o) {
  const { history, actions: a } = o, now = o.now || (() => Date.now());
  const here = Object.freeze({ conn: o.conn, name: o.name, kind: o.kind });
  let sent = null;          // { text, at }: the echo of this is not the machine's copy
  const echo = (text) => !!sent && sent.text === text && now() - sent.at < ECHO_MS;
  const sending = (text) => { sent = { text, at: now() }; };

  const addText = (text, from) => history.add({ kind: 'text', text, from });
  async function addImage(blob, from, name) {
    let preview = null;
    try { preview = await o.thumbnail?.(blob); } catch { /* no preview */ }
    return history.add({ kind: 'image', blob, ...(preview ? { preview } : {}), ...(name ? { name } : {}), from });
  }

  /** Files the machine offers: the older offer of this machine cannot be fetched any more. */
  function machineFiles(list, batch) {
    history.sessionEnded(o.conn);
    const rows = topLevel(list);
    if (!rows.length) return Promise.resolve(null);
    const size = rows.every((r) => r.size >= 0) ? rows.reduce((n, r) => n + r.size, 0) : undefined;
    return history.add({ kind: 'files', name: rows[0].name + (rows.length > 1 ? ` +${rows.length - 1}` : ''), size, ref: String(batch), from: here });
  }

  async function insert(entry) {
    const p = plan(entry, a.target());
    if (p.do === 'none') { o.say(p.why); return p; }
    if (entry.kind === 'text' && a.secret?.()) history.skip(entry.text);
    if (p.do === 'type') a.type(p.text);
    else if (p.do === 'ask') o.ask(p.text, () => (a.target() ? a.type(p.text) : o.say('no_session')));
    else if (p.do === 'clipboard+paste') {
      sending(p.text);
      const r = a.clipboard(p.text);
      if (r === 'sent') a.pasteKey(); else o.say(r.toLowerCase());
    } else if (p.do === 'image+paste') a.image(p.blob, p.name);
    else if (p.do === 'files+paste') {
      // the bytes are on that machine: what it still holds in its clipboard is pasted there, anything else cannot be moved from here
      if (p.from === o.conn && a.offered?.(p.ref)) a.pasteKey(); else o.say('other_page');
    } else if (p.do === 'files+fetch') {
      if (a.fetchFiles) await a.fetchFiles(entry); else o.say('other_page');
    } else if (p.do === 'upload') {
      if (!p.file) { o.say('other_page'); return p; }
      const paths = await a.upload(p.file.blob, p.file.name);
      if (!paths) return p;          // the uploader said why
      const done = afterUpload(paths);
      if (done.do === 'type') a.type(done.text); else o.say(done.why);
    }
    return p;
  }

  return {
    insert, sending,
    machineText: (text) => (echo(text) ? Promise.resolve(null) : addText(text, here)),
    machineImage: (blob) => addImage(blob, here),
    machineFiles,
    deviceText(text) {
      sending(text);
      if (a.secret?.()) { history.skip(text); return Promise.resolve(null); }          // a password, perhaps from another password manager
      return addText(text, DEVICE);
    },
    deviceImage: (blob, name) => addImage(blob, DEVICE, name),
    /**
     * The one paste: the device's clipboard when the page may read it and it holds text, else the newest entry of the history. Never both.
     * read() resolves {text?, problem?, refused?} (clipperm.js); send(text) gives the device's text to the machine; problem(key): nothing to paste at all; refused(key): the device could not be read.
     */
    async paste({ read, send, problem, refused }) {
      const r = await read();
      if (r.text) { this.deviceText(r.text); send(r.text); return 'device'; }
      // the browser refused or cannot read: what the device holds is unknown, so nothing old is put in; the person is told why and picks
      if (r.refused) { refused?.(r.problem); return 'refused'; }
      const newest = history.list()[0];
      if (!newest) { problem?.(r.problem); return 'nothing'; }
      await insert(newest);
      return 'history';
    },
    sessionEnded: () => history.sessionEnded(o.conn),
  };
}
