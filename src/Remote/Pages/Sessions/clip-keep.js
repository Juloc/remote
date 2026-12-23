/* =====================================================================
 * The clipboard history through a navigation inside one tab (docs/DECISIONS.md 39): Remote's pages are full page loads. After every change a copy is written into sessionStorage, sealed with this browser's device key
 * (Vault/devicekey.js: AES-GCM, not extractable), under a key that names the person; a new page opens it and checks it field by field like a message of another page. Without crypto.subtle or IndexedDB nothing is
 * written. tests/frontend/session/clip-keep.test.mjs.
 * ===================================================================== */
import { DeviceKey } from './devicekey.js';
import { b64encode, b64decode, utf8, fromUtf8 } from './encstring.js';
import { PERSON_RE, applyState, peerState } from './clip-share.js';

export const KEEP_PREFIX = 'rs.clip.history.';
/** The sealed copy (base64) at most; the pictures' bytes in it at most. */
export const MAX_STORED = 2 * 1024 * 1024, MAX_KEPT_IMAGE_BYTES = 1024 * 1024;
const MAX_PLAIN = Math.floor(MAX_STORED * 3 / 4) - 64;

const packBlob = async (blob) => ({ type: blob.type, data: b64encode(new Uint8Array(await blob.arrayBuffer())) });
const unpackBlob = (b) => new Blob([b64decode(b.data)], { type: String(b.type) });

/** The history's state as text of at most MAX_PLAIN bytes: what must not come back first, then the entries, newest first, as long as they fit. */
export async function packState({ entries, guards, removed, cleared }) {
  const state = { entries: [], guards: guards.map((g) => ({ salt: b64encode(g.salt), hash: b64encode(g.hash), long: g.long })), removed, cleared };
  let size = utf8(JSON.stringify(state)).length, pictures = 0;
  for (const entry of entries) {
    const { blob, preview, ...e } = entry;
    if (blob && pictures + blob.size <= MAX_KEPT_IMAGE_BYTES) e.blob = await packBlob(blob);
    if (preview) e.preview = await packBlob(preview);
    if (e.kind === 'image' && !e.blob && !e.preview) continue;          // a picture without bytes and preview shows nothing
    let n = utf8(JSON.stringify(e)).length + 1;
    if (size + n > MAX_PLAIN && e.blob && e.preview) { delete e.blob; n = utf8(JSON.stringify(e)).length + 1; }          // the preview alone still shows it
    if (size + n > MAX_PLAIN) continue;
    size += n;
    if (e.blob) pictures += blob.size;
    state.entries.push(e);
  }
  return JSON.stringify(state);
}

/** The text of packState as a checked state, or null. Files are gone: the session that offered them ended with its page. */
export function unpackState(text) {
  try {
    const s = JSON.parse(text);
    return peerState({
      ...s,
      guards: s.guards.map((g) => ({ ...g, salt: b64decode(g.salt), hash: b64decode(g.hash) })),
      entries: s.entries.map((e) => ({ ...e, ...(e.blob ? { blob: unpackBlob(e.blob) } : {}), ...(e.preview ? { preview: unpackBlob(e.preview) } : {}), ...(e.kind === 'files' ? { gone: true } : {}) })),
    });
  } catch { return null; }
}

const session = () => { try { return globalThis.sessionStorage; } catch { return null; } };

/**
 * @param {{history: object, person: string, storage?: Storage, deviceKey?: DeviceKey|null, win?: Window, delay?: number}} o
 * @returns {{ ready: Promise<void>, flush(): Promise<void>, close(): void }}  ready: the kept copy is in the history
 */
export function createClipKeep({ history, person, storage = session(), deviceKey, win = globalThis.window, delay = 40 }) {
  const key = deviceKey === undefined ? (globalThis.crypto?.subtle && globalThis.indexedDB ? new DeviceKey() : null) : deviceKey;
  if (!storage || !key || typeof person !== 'string' || !PERSON_RE.test(person)) return { ready: Promise.resolve(), flush: async () => {}, close() {} };
  const name = KEEP_PREFIX + person.toLowerCase();
  let timer = null, dirty = false, restored = false, latest = 0, writing = Promise.resolve();
  const forget = (k = name) => { try { storage.removeItem(k); } catch { /* blocked */ } };

  // another person signed in in this tab: theirs goes
  try { for (const k of Array.from({ length: storage.length }, (_, i) => storage.key(i))) if (k?.startsWith(KEEP_PREFIX) && k !== name) forget(k); } catch { /* blocked */ }

  function write() {
    clearTimeout(timer); timer = null;
    if (dirty && restored && !history.isClosed()) writing = store();
    return writing;
  }
  async function store() {
    dirty = false;
    const mine = ++latest;
    try {
      const sealed = await key.wrap(utf8(await packState(history.snapshot())));
      if (mine === latest && !history.isClosed() && sealed.length <= MAX_STORED) storage.setItem(name, sealed);
    } catch { /* full or no key: this page only */ }
  }
  const later = () => { dirty = true; if (timer === null) timer = setTimeout(write, delay); };

  const off = history.onChange((event, local) => {
    if (event.type === 'closed') { latest++; clearTimeout(timer); forget(); return; }
    // what is taken out must not survive in the stored copy, also when the page goes before the new one is written
    // (the restore itself tells the kept copy's own removals: the copy stays while it is read)
    if ((event.type === 'remove' || event.type === 'clear') && (local || restored)) { latest++; forget(); }
    later();
  });

  async function restore() {
    let text = null;
    try { text = storage.getItem(name); } catch { /* blocked */ }
    if (text) {
      let state = null;
      try { state = unpackState(fromUtf8(await key.unwrap(text))); } catch { /* another key (signed out meanwhile) or damaged */ }
      if (!state) forget();
      else if (!history.isClosed()) await applyState(history, state);
    }
    restored = true;
    if (dirty) later();
  }
  const ready = restore();

  // the next page is asked for before this one goes: what waits is written now
  const flush = () => (timer === null ? writing : write());
  for (const type of ['beforeunload', 'pagehide']) win?.addEventListener(type, flush);

  return {
    ready, flush,
    close() { off(); clearTimeout(timer); for (const type of ['beforeunload', 'pagehide']) win?.removeEventListener(type, flush); },
  };
}
