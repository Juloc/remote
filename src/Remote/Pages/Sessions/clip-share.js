/* =====================================================================
 * One clipboard history for all pages of this browser (docs/DECISIONS.md 39), over a BroadcastChannel (session-peers.js is the pattern); tests/frontend/session/clip-share.test.mjs. The channel is named after the
 * signed-in person, so two people on one browser never see each other's. A new page asks and takes the first answer. Every message is checked field by field and dropped when it is not exactly the shape.
 * A sign-out clears the history in all pages: a sign-out form sent from this page, or (sent from a page without this module) the server answering 401 when this page comes to the front again.
 * ===================================================================== */
import { MAX_ENTRIES, MAX_NAME, MAX_PREVIEW_BYTES, MAX_IMAGE_BYTES, MAX_REF, MAX_TEXT_BYTES, MAX_GUARDS, MAX_REMOVED, newId } from './clip-history.js';

const ID_RE = /^[A-Za-z0-9-]{8,64}$/;
export const PERSON_RE = /^[0-9a-fA-F-]{36}$/;

const isObject = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
/** The object has every required field and nothing besides those and the optional ones. */
const shape = (x, required, optional = []) => isObject(x) && required.every((k) => k in x) && Object.keys(x).every((k) => required.includes(k) || optional.includes(k));
const str = (s, max) => typeof s === 'string' && s.length <= max;
const id = (s) => typeof s === 'string' && ID_RE.test(s);
const picture = (b, max) => typeof Blob === 'function' && b instanceof Blob && b.type.startsWith('image/') && b.size <= max;

const FIELDS = { text: [['text'], ['name', 'size']], image: [[], ['blob', 'preview', 'name', 'size']], files: [['name'], ['size', 'ref', 'gone']] };

/** An entry another page sent, or null. */
export function peerEntry(e) {
  const f = isObject(e) && Object.hasOwn(FIELDS, e.kind) ? FIELDS[e.kind] : null;
  if (!f || !shape(e, ['id', 'kind', 'from', 'at', ...f[0]], f[1])) return null;
  if (!id(e.id) || !Number.isFinite(e.at) || !shape(e.from, ['conn', 'name', 'kind']) || !str(e.from.conn, 64) || !str(e.from.name, 80) || !str(e.from.kind, 16)) return null;
  if ('name' in e && !str(e.name, MAX_NAME)) return null;
  if ('size' in e && !(Number.isSafeInteger(e.size) && e.size >= 0)) return null;
  if ('text' in e && !(str(e.text, MAX_TEXT_BYTES) && e.text)) return null;
  if ('blob' in e && !picture(e.blob, MAX_IMAGE_BYTES)) return null;
  if ('preview' in e && !picture(e.preview, MAX_PREVIEW_BYTES)) return null;
  if ('ref' in e && !str(e.ref, MAX_REF)) return null;
  if ('gone' in e && e.gone !== true) return null;
  return e;
}

const bytes = (b, n) => b instanceof Uint8Array && b.length === n;
export const peerGuard = (g) => (shape(g, ['salt', 'hash', 'long']) && bytes(g.salt, 16) && bytes(g.hash, 32) && typeof g.long === 'boolean' ? g : null);
const time = (n) => Number.isFinite(n) && n >= 0;

/** The state of another page or of the kept copy: every field checked, else null. */
export function peerState(s) {
  return isObject(s) && Array.isArray(s.entries) && s.entries.length <= MAX_ENTRIES && s.entries.every(peerEntry)
    && Array.isArray(s.guards) && s.guards.length <= MAX_GUARDS && s.guards.every(peerGuard)
    && Array.isArray(s.removed) && s.removed.length <= MAX_REMOVED && s.removed.every(id) && time(s.cleared) ? s : null;
}

/** Puts a checked state into the history: first what must not be there, then the entries, oldest first. */
export function applyState(history, s) {
  for (const guard of s.guards) history.receive({ type: 'guard', guard });
  if (s.cleared) history.receive({ type: 'clear', at: s.cleared });
  for (const rm of s.removed) history.receive({ type: 'remove', id: rm });
  return Promise.all([...s.entries].reverse().map((entry) => history.receive({ type: 'add', entry })));
}

/** A message of another page as { t, ... }, or null. */
export function peerMessage(m) {
  if (!isObject(m)) return null;
  switch (m.t) {
    case 'ask': return shape(m, ['t', 'key']) && id(m.key) ? m : null;
    case 'add': return shape(m, ['t', 'e']) && peerEntry(m.e) ? m : null;
    case 'rm': return shape(m, ['t', 'id']) && id(m.id) ? m : null;
    case 'gone': return shape(m, ['t', 'ids']) && Array.isArray(m.ids) && m.ids.length <= MAX_ENTRIES && m.ids.every(id) ? m : null;
    case 'skip': return shape(m, ['t', 'g']) && peerGuard(m.g) ? m : null;
    case 'clear': return shape(m, ['t', 'at']) && time(m.at) ? m : null;
    case 'out': return shape(m, ['t']) ? m : null;
    case 'all': return shape(m, ['t', 'to', 'entries', 'guards', 'removed', 'cleared']) && id(m.to) && peerState(m) ? m : null;
    default: return null;
  }
}

/** Whether the server still knows the session: only its plain "401" counts, not a line that is down. */
async function stillSignedIn() {
  try { return (await fetch('/api/remote/pins', { headers: { 'X-Base': '1' }, cache: 'no-store' })).status !== 401; } catch { return true; }
}

/**
 * @param {{history: object, person: string, Channel?: typeof BroadcastChannel, doc?: Document, win?: Window, signedIn?: () => Promise<boolean>}} o
 * person: `root.dataset.person` of the session page; without it nothing is shared.
 * @returns {{ signOut(): void, check(): Promise<void>, close(): void }}
 */
export function createClipShare({ history, person, Channel = globalThis.BroadcastChannel, doc = globalThis.document, win = globalThis.window, signedIn = stillSignedIn }) {
  const key = newId();
  let ch = typeof Channel === 'function' && typeof person === 'string' && PERSON_RE.test(person) ? new Channel(`rs.clip.${person.toLowerCase()}`) : null;
  let answered = false;
  const say = (m) => { try { ch?.postMessage(m); } catch { /* closed */ } };
  const shut = () => { ch?.close(); ch = null; };

  const off = history.onChange((event, local) => {
    if (!local) return;
    if (event.type === 'add') say({ t: 'add', e: event.entry });
    else if (event.type === 'remove') say({ t: 'rm', id: event.id });
    else if (event.type === 'gone') say({ t: 'gone', ids: event.ids });
    else if (event.type === 'guard') say({ t: 'skip', g: event.guard });
    else if (event.type === 'clear') say({ t: 'clear', at: event.at });
  });

  if (ch) ch.onmessage = (ev) => {
    const m = peerMessage(ev.data);
    if (!m) return;
    if (m.t === 'ask') {
      const s = history.snapshot();
      if (s.entries.length || s.guards.length || s.removed.length || s.cleared) say({ t: 'all', to: m.key, ...s });          // a page with nothing stays silent: the first answer is one with something in it
    } else if (m.t === 'all') {
      if (m.to !== key || answered) return;
      answered = true;
      applyState(history, m);
    } else if (m.t === 'add') history.receive({ type: 'add', entry: m.e });
    else if (m.t === 'rm') history.receive({ type: 'remove', id: m.id });
    else if (m.t === 'gone') history.receive({ type: 'gone', ids: m.ids });
    else if (m.t === 'skip') history.receive({ type: 'guard', guard: m.g });
    else if (m.t === 'clear') history.receive({ type: 'clear', at: m.at });
    else { history.close(); shut(); }
  };
  say({ t: 'ask', key });

  function signOut() { say({ t: 'out' }); history.close(); shut(); }
  const check = async () => { if (!history.isClosed() && !(await signedIn())) signOut(); };
  const submitted = (ev) => {
    const action = ev.target?.getAttribute?.('action');
    if (action && new URL(action, win?.location?.href || 'http://localhost/').pathname === '/sign-out') signOut();
  };
  const shown = () => { if (doc.visibilityState === 'visible') check(); };
  const hidden = () => history.sessionEnded();          // the page goes and its sessions with it
  doc?.addEventListener('submit', submitted, true);
  doc?.addEventListener('visibilitychange', shown);
  win?.addEventListener('pagehide', hidden);

  return {
    signOut, check,
    close() {
      off(); shut();
      doc?.removeEventListener('submit', submitted, true);
      doc?.removeEventListener('visibilitychange', shown);
      win?.removeEventListener('pagehide', hidden);
    },
  };
}
