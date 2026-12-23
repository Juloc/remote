/* =====================================================================
 * The history of the last copied texts, pictures and files (docs/DECISIONS.md 39), without a DOM (tests/frontend/session/clip-history.test.mjs). Memory only: nothing is written to storage or sent to the server.
 * An entry: { id, kind: 'text'|'image'|'files', text?, blob?, preview?, name?, size?, ref?, gone?, from: { conn, name, kind }, at }. blob holds the bytes of a picture, preview a small picture of it; ref is the
 * opaque handle of the session that offers files. list() marks `here` on the entries this page added: only that page's session can fetch their files.
 * A vault password is told with skip() before it reaches any clipboard: equal texts are then dropped as long as the history lives. Of it only a salted SHA-256 is kept, never the text.
 * What was removed or cleared is remembered (ids, a time), so an older copy of the history (clip-keep.js, another page) cannot bring it back.
 * ===================================================================== */
export const MAX_ENTRIES = 30, MAX_IMAGE_BYTES = 32 * 1024 * 1024, MAX_TEXT_BYTES = 1024 * 1024, MAX_PREVIEW_BYTES = 64 * 1024, MAX_GUARDS = 200, MAX_REMOVED = 100;
/** A longer text is compared only with guards of a longer one, so a large copy is not hashed 200 times. */
const LONG_TEXT = 4096;
export const MAX_NAME = 255, MAX_REF = 64;
const KINDS = ['text', 'image', 'files'];
const enc = new TextEncoder();

/** A machine clipboard sends a text back with its own line ends and a closing zero: compared without them. */
const normal = (text) => String(text).replace(/\r\n?/g, '\n').replace(/[\n\u0000]+$/, '');

const tooLong = (text) => text.length > MAX_TEXT_BYTES || (text.length * 3 > MAX_TEXT_BYTES && enc.encode(text).length > MAX_TEXT_BYTES);
const isBlob = (b) => typeof Blob === 'function' && b instanceof Blob;
const cut = (s, max) => String(s ?? '').slice(0, max);

export function newId() {
  return globalThis.crypto && crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + '-' + Math.random().toString(36).slice(2, 10);
}

/** The entry of an input, with only the fields of its kind, or null when it cannot be one. */
function build(input, at) {
  if (!input || !KINDS.includes(input.kind)) return null;
  const from = input.from || {};
  const e = { id: input.id || newId(), kind: input.kind, from: Object.freeze({ conn: cut(from.conn, 64), name: cut(from.name, 80), kind: cut(from.kind, 16) }), at };
  if (input.name) e.name = cut(input.name, MAX_NAME);
  if (Number.isSafeInteger(input.size) && input.size >= 0) e.size = input.size;
  if (input.kind === 'text') {
    if (typeof input.text !== 'string' || !input.text || tooLong(input.text)) return null;
    e.text = input.text;
  } else if (input.kind === 'image') {
    if (isBlob(input.blob)) { e.blob = input.blob; e.size ??= input.blob.size; }
    if (isBlob(input.preview) && input.preview.size <= MAX_PREVIEW_BYTES) e.preview = input.preview;
    if (!e.blob && !e.preview) return null;
  } else {
    if (!e.name) return null;
    if (typeof input.ref === 'string' && input.ref) e.ref = cut(input.ref, MAX_REF);
    if (input.gone) e.gone = true;
  }
  return e;
}

const sameThing = (a, b) => a.id === b.id || (a.kind === b.kind && ((a.kind === 'text' && a.text === b.text) || (a.kind === 'files' && !!a.ref && a.ref === b.ref && a.from.conn === b.from.conn)));

/**
 * @param {{now?: () => number, subtle?: SubtleCrypto|null}} [o]
 * onChange(fn) calls fn(event, local): local is false for what another page of this browser told (clip-share.js) or a kept copy (clip-keep.js). Events: {type:'add', entry}, {type:'remove', id},
 * {type:'clear', at}, {type:'gone', ids}, {type:'guard', guard:{salt, hash, long}}, {type:'closed'}.
 */
export function createClipHistory({ now = () => Date.now(), subtle = globalThis.crypto ? globalThis.crypto.subtle : null } = {}) {
  let entries = [], guards = [], removed = [], cleared = 0, version = 0, closed = false, chain = Promise.resolve();
  const mine = new Set(), listeners = new Set();
  const emit = (event, local) => { for (const fn of listeners) { try { fn(event, local); } catch { /* a listener of its own */ } } };
  const frozen = (e) => Object.freeze({ ...e, here: mine.has(e.id) });

  async function digest(salt, text) {
    const bytes = enc.encode(normal(text)), all = new Uint8Array(salt.length + bytes.length);
    all.set(salt); all.set(bytes, salt.length);
    return new Uint8Array(await subtle.digest('SHA-256', all));
  }
  const isLong = (text) => normal(text).length > LONG_TEXT;
  async function matches(guard, text) {
    await guard.ready;
    if (!guard.hash) return true;          // this browser cannot hash (no secure page): from then on no text is kept at all
    if (guard.long !== isLong(text)) return false;
    const h = await digest(guard.salt, text);
    return h.length === guard.hash.length && h.every((b, i) => b === guard.hash[i]);
  }
  async function blocked(text) {
    for (const g of guards) if (await matches(g, text)) return true;
    return false;
  }

  function forgotten(id) { removed.push(id); removed = removed.slice(-MAX_REMOVED); }

  function drop(ids, local) {
    for (const id of ids) {
      forgotten(id);
      const i = entries.findIndex((e) => e.id === id);
      if (i < 0) continue;
      entries.splice(i, 1); mine.delete(id);
      emit({ type: 'remove', id }, local);
    }
  }

  function wipe(at, local) {
    cleared = Math.max(cleared, at);
    for (const e of entries) if (e.at <= at) mine.delete(e.id);
    entries = entries.filter((e) => e.at > at);
    emit({ type: 'clear', at }, local);
  }

  function trim() {
    for (const e of entries.splice(MAX_ENTRIES)) mine.delete(e.id);
    let bytes = entries.reduce((n, e) => n + (e.blob ? e.blob.size : 0), 0);
    for (let i = entries.length - 1; i >= 0 && bytes > MAX_IMAGE_BYTES; i--) {
      if (!entries[i].blob) continue;
      bytes -= entries[i].blob.size;
      const { blob, ...rest } = entries[i];
      entries[i] = rest;
    }
  }

  function insert(entry, local) {
    const old = entries.filter((e) => sameThing(e, entry));
    if (!local && old.some((e) => e.at > entry.at)) return null;          // a history from another page never replaces what is newer here
    entries = entries.filter((e) => !old.includes(e));
    for (const e of old) mine.delete(e.id);
    const at = entries.findIndex((e) => e.at <= entry.at);
    entries.splice(at < 0 ? entries.length : at, 0, entry);
    if (local) mine.add(entry.id);
    trim();
    const kept = entries.find((e) => e.id === entry.id);
    if (!kept) return null;
    emit({ type: 'add', entry: kept }, local);
    return frozen(kept);
  }

  function put(input, local) {
    const at = Number.isFinite(input?.at) ? input.at : Math.max(now(), cleared + 1), entry = build(input, at);
    if (!entry || closed) return Promise.resolve(null);
    const done = chain.then(async () => {
      if (entry.kind === 'text') {
        let seen;
        do { seen = version; if (await blocked(entry.text)) return null; } while (seen !== version);          // a skip() may come while this is hashed
      }
      return closed || entry.at <= cleared || removed.includes(entry.id) ? null : insert(entry, local);
    });
    chain = done.catch(() => null);
    return chain;
  }

  function guard(g) { guards.push(g); guards = guards.slice(-MAX_GUARDS); version++; }

  function gone(ids, local) {
    const done = [];
    entries = entries.map((e) => { if (e.kind !== 'files' || e.gone || !ids.includes(e.id)) return e; done.push(e.id); return { ...e, gone: true }; });
    if (done.length) emit({ type: 'gone', ids: done }, local);
  }

  return {
    /** Keeps a copy of the newest first; the same text moves to the top. Resolves the entry, or null when it was not kept (the vault's, too long, not an entry). */
    add: (input) => put(input, true),
    remove(id) { drop([id], true); },
    clear() { wipe(Math.max(now(), cleared, ...entries.map((e) => e.at)), true); },
    list: () => entries.map(frozen),
    get(id) { const e = entries.find((x) => x.id === id); return e ? frozen(e) : null; },
    onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    /** The vault copies or types this text: call BEFORE it is written anywhere. Takes effect at once; resolves when the other pages can be told. */
    skip(text) {
      const value = String(text ?? '');
      if (!normal(value) || closed) return Promise.resolve();
      const g = { salt: crypto.getRandomValues(new Uint8Array(16)), hash: null, long: isLong(value), ready: null };
      g.ready = (async () => { try { g.hash = await digest(g.salt, value); } catch { /* stays null: matches() drops all texts */ } })();
      guard(g);
      drop(entries.filter((e) => e.kind === 'text' && normal(e.text) === normal(value)).map((e) => e.id), true);
      return g.ready.then(() => { if (g.hash && !closed) emit({ type: 'guard', guard: { salt: g.salt, hash: g.hash, long: g.long } }, true); });
    },
    /** A session of this page ended (conn), or the page goes (no conn): the files it offered cannot be fetched any more. */
    sessionEnded(conn) { gone(entries.filter((e) => e.kind === 'files' && mine.has(e.id) && (conn === undefined || e.from.conn === conn)).map((e) => e.id), true); },
    /** Signed out: everything goes and nothing is taken any more. */
    close() { if (closed) return; closed = true; entries = []; guards = []; removed = []; mine.clear(); emit({ type: 'closed' }, true); },
    isClosed: () => closed,
    /** For clip-share.js and clip-keep.js: what another page needs. */
    snapshot: () => ({ entries: entries.slice(), guards: guards.filter((g) => g.hash).map(({ salt, hash, long }) => ({ salt, hash, long })), removed: removed.slice(), cleared }),
    /** For clip-share.js and clip-keep.js: what another page told (already checked there). Resolves when it is applied. */
    receive(event) {
      if (closed) return Promise.resolve(null);
      if (event.type === 'add') return put(event.entry, false);
      if (event.type === 'remove') drop([event.id], false);
      else if (event.type === 'gone') gone(event.ids, false);
      else if (event.type === 'clear') wipe(event.at, false);
      else if (event.type === 'guard') {
        const g = { ...event.guard, ready: Promise.resolve() };
        if (guards.some((x) => x.hash && x.hash.join() === g.hash.join())) return Promise.resolve(null);          // told twice (the kept copy and another page)
        guard(g);
        chain = chain.then(async () => {
          const hit = [];
          for (const e of entries.filter((x) => x.kind === 'text')) if (await matches(g, e.text)) hit.push(e.id);
          drop(hit, false);
        }).catch(() => null);
        return chain;
      }
      return Promise.resolve(null);
    },
  };
}
