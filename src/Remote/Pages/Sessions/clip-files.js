/* =====================================================================
 * Files copied on one computer and pasted on another (the owner's rule "the newest copy wins", docs/DECISIONS.md 47). Only the page that holds a session can fetch its files, so the page that pastes asks the
 * other page of this browser over a BroadcastChannel (named after the person, as clip-share.js): first the list, then one ticket after the other. A ticket is the one of the ordinary download: it holds once,
 * 30 seconds and only for this person. Every message is checked field by field. Tests: tests/frontend/session/clip-files.test.mjs.
 * ===================================================================== */
import { PERSON_RE } from './clip-share.js';
import { newId } from './clip-history.js';

const LIST_MS = 2000, TICKET_MS = 40000, MAX_LIST = 10000, MAX_SEEN = 40;
const id = (s) => typeof s === 'string' && /^[A-Za-z0-9-]{8,64}$/.test(s);
const path = (s) => typeof s === 'string' && s.length <= 1200;
const listed = (f) => !!f && typeof f === 'object' && path(f.name) && f.name !== '' && Number.isFinite(f.size) && typeof f.dir === 'boolean';
const sig = (s) => !!s && typeof s === 'object' && (typeof s.t === 'string' || typeof s.f === 'string' || (Number.isFinite(s.p) && ArrayBuffer.isView(s.rgb) && s.rgb.length === 768));

/** A message of another page, or null. */
export function fileMessage(m) {
  if (!m || typeof m !== 'object' || !id(m.key)) return null;
  switch (m.t) {
    case 'list': return id(m.entry) ? m : null;
    case 'file': return id(m.entry) && path(m.path) ? m : null;
    case 'files': return Array.isArray(m.files) && m.files.length <= MAX_LIST && m.files.every(listed) ? m : null;
    case 'ticket': return typeof m.ticket === 'string' && m.ticket.length > 0 && m.ticket.length <= 64 ? m : null;
    case 'no': return m;
    case 'offer': return id(m.entry) && sig(m.device) ? m : null;
    default: return null;
  }
}

/**
 * @param {{ person: string, held: (entry: string) => object[]|null, ticket: (path: string) => Promise<string|null>, load?: (ticket: string, signal?: AbortSignal) => Promise<Blob>, Channel?: typeof BroadcastChannel }} o
 * held(entry): the files of that entry of the history when THIS page's session offers them now; ticket(path): a ticket for one of them.
 */
export function createFilePeer({ person, held, ticket, Channel = globalThis.BroadcastChannel, load = async (x, signal) => {
  const r = await fetch('/api/remote/clip/' + encodeURIComponent(x), { signal, cache: 'no-store' });
  if (!r.ok) throw new Error(String(r.status));
  return r.blob();
} }) {
  let ch = typeof Channel === 'function' && typeof person === 'string' && PERSON_RE.test(person) ? new Channel(`rs.files.${person.toLowerCase()}`) : null;
  const waiting = new Map(), seen = new Map();
  const say = (m) => { try { ch?.postMessage(m); } catch { /* closed */ } };
  const ask = (m, answer, ms) => new Promise((resolve) => {
    if (!ch) return resolve(null);
    const key = newId(), done = (x) => { clearTimeout(timer); waiting.delete(key); resolve(x); }, timer = setTimeout(() => done(null), ms);
    waiting.set(key, (got) => done(got.t === answer ? got : null));
    say({ ...m, key });
  });
  if (ch) ch.onmessage = async (ev) => {
    const m = fileMessage(ev.data);
    if (!m) return;
    if (m.t === 'offer') { seen.set(m.entry, m.device); if (seen.size > MAX_SEEN) seen.delete(seen.keys().next().value); return; }
    if (m.t !== 'list' && m.t !== 'file') { waiting.get(m.key)?.(m); return; }
    const files = held(m.entry);
    if (!files) return;          // another page has them, or nobody any more: the asking page stops waiting by itself
    if (m.t === 'list') { say({ t: 'files', key: m.key, files: files.map((f) => ({ name: f.name, size: f.size, dir: !!f.dir })) }); return; }
    const got = files.some((f) => f.name === m.path && !f.dir) ? await ticket(m.path) : null;
    say(got ? { t: 'ticket', key: m.key, ticket: got } : { t: 'no', key: m.key });
  };
  return {
    /** What this device's clipboard held when these files were copied: the same content later is older than they are. */
    offered(entry, device) { seen.set(entry, device); say({ t: 'offer', key: newId(), entry, device }); },
    deviceAt: (entry) => seen.get(entry) || null,
    /** The list of the entry, or null when no open page has it any more. */
    async list(entry) { return (await ask({ t: 'list', entry }, 'files', LIST_MS))?.files || null; },
    /** The files as entries { path, file } or { path, dir } for remote-send.js, one after the other; throws when one cannot be had. */
    async fetch(entry, files, { signal, step = () => {} } = {}) {
      const items = [];
      for (const f of files) {
        if (signal?.aborted) throw new Error('aborted');
        if (f.dir) { if (!files.some((x) => x.name.startsWith(f.name + '/'))) items.push({ path: f.name, dir: true }); continue; }
        step(f, items.length);
        const name = f.name.slice(f.name.lastIndexOf('/') + 1);
        if (f.size === 0) { items.push({ path: f.name, file: new File([], name) }); continue; }
        const got = await ask({ t: 'file', entry, path: f.name }, 'ticket', TICKET_MS);
        if (!got) throw new Error('gone');
        items.push({ path: f.name, file: new File([await load(got.ticket, signal)], name) });
      }
      return items;
    },
    close() { ch?.close(); ch = null; for (const w of [...waiting.values()]) w({ t: 'no' }); },
  };
}

/**
 * The copy of another computer that is to be pasted instead of what this device holds, or null. It must be the newest of all open pages (the first of the history), and this device's content must be older: seen here
 * before they were copied, held when they were, or in the history before them. Content that nobody has seen counts as newer, but is not sure (the person may have copied it elsewhere before or after).
 * @param {{ list: object[], conn: string, sig: object|null, known: { sig: object|null, at: number }, at: (entry: string) => object|null, same: (a: object, b: object) => boolean, textSig: (text: string) => object }} o
 */
export function newerElsewhere({ list, conn, sig: now, known, at, same, textSig }) {
  const e = list[0];
  if (!e || e.kind !== 'files' || e.gone || !e.from.conn || e.from.conn === conn) return { entry: null, sure: false };
  if (now && same(now, known.sig) && known.at >= e.at) return { entry: null, sure: false };          // it came here after the files
  const old = !now || same(now, known.sig) || same(now, at(e.id)) || list.some((x) => x.kind === 'text' && x.at < e.at && same(now, textSig(x.text)));
  return { entry: e, sure: old };
}
