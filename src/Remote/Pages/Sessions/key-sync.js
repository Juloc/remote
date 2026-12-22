/* =====================================================================
 * The person's keys on every device (docs/DECISIONS.md 35), without a DOM (tests/frontend/session/key-sync.test.mjs). The rows of this browser are drawn at once; this module then asks the server, takes what another device saved and sends
 * what changed here. Beside the rows the browser keeps what it saw last: { person, version, base (the rows of that version), changedAt }. "Changed here" is simply rows that differ from base, so nothing is sent when nothing changed. A save
 * names its version; when the server has a newer one, both are merged key by key against base, and for the same key the later change wins. Without a server everything works as before and the next save or start tries again.
 * ===================================================================== */
export const SYNC_STORE = 'rs.keyrows.sync';

const KEY_FIELDS = ['label', 'type', 'value', 'scope', 'icon', 'conn'];
const TYPES = ['chord', 'seq', 'text', 'mod', 'action'];
// what the server refuses in a text: control characters and half surrogate pairs (a label cut in the middle of an emoji)
const plain = (s) => s.replace(/[\u0000-\u001f\u007f-\u009f]/g, '').replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '');

/** The rows in the one form they are compared and sent in: the known fields, in a fixed order (the database keeps no order of the fields of an object). */
export function clean(rows) {
  return rows.map((r) => ({
    id: String(r.id), fixed: !!r.fixed, ...(typeof r.title === 'string' ? { title: plain(r.title) } : {}),
    items: r.items.filter((k) => k && TYPES.includes(k.type) && typeof k.label === 'string' && typeof k.value === 'string')
      .map((k) => Object.fromEntries(KEY_FIELDS.filter((f) => typeof k[f] === 'string').map((f) => [f, plain(k[f])]))),
  }));
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** The keys of one row by what they do (and where); the label is what may change. Two equal keys are told apart by their count. */
function byIdentity(row) {
  const map = new Map(), count = new Map();
  for (const k of row ? row.items : []) {
    const id = JSON.stringify([k.type, k.type === 'text' ? k.value : k.value.toLowerCase(), k.scope || '', k.conn || '']);
    const n = count.get(id) || 0; count.set(id, n + 1);
    map.set(id + n, k);
  }
  return map;
}

function mergeRow(base, mine, theirs, mineLater) {
  const b = byIdentity(base), m = byIdentity(mine), t = byIdentity(theirs);
  const pick = (id) => {
    const bk = b.get(id), mk = m.get(id), tk = t.get(id);
    if (same(mk, tk) || same(tk, bk)) return mk;          // the same on both sides, or only this device changed it (or took it away)
    if (same(mk, bk)) return tk;
    return mineLater ? mk : tk;
  };
  const order = (map, other) => [...map.keys()].filter((id) => other.has(id));
  const moved = (side) => !same(order(side, b), order(b, side));
  const mineFirst = moved(m) && (!moved(t) || mineLater);
  const ids = new Set([...(mineFirst ? m : t).keys(), ...(mineFirst ? t : m).keys()]);
  return [...ids].map(pick).filter(Boolean);
}

/** Three ways: base is what both had, mine and theirs what they are now. */
export function mergeRows(base, mine, theirs, mineLater) {
  const find = (rows, id) => rows.find((r) => r.id === id);
  const ids = new Set([...theirs, ...mine].map((r) => r.id));
  return [...ids].map((id) => ({ ...(find(theirs, id) || find(mine, id)), items: mergeRow(find(base, id), find(mine, id), find(theirs, id), mineLater) }));
}

/** A device that never synced: what the server has, plus the keys only this device has (those of the default are not its own). */
export function addOwnKeys(defaults, mine, theirs) {
  return theirs.map((row) => {
    const t = byIdentity(row), d = byIdentity(defaults.find((r) => r.id === row.id));
    const own = [...byIdentity(mine.find((r) => r.id === row.id))].filter(([id]) => !t.has(id) && !d.has(id)).map(([, k]) => k);
    return { ...row, items: [...row.items, ...own] };
  });
}

/**
 * @param {{request: (method: string, body?: object, opts?: object) => Promise<{ok: boolean, data: object}>, storage: Storage, defaults: object[], read: () => object[], apply: (rows: object[]) => void, busy?: () => boolean,
 *          delay?: number, later?: typeof setTimeout, cancel?: typeof clearTimeout, now?: () => number}} o
 * request talks to /api/remote/key-rows; read gives the rows of the page and apply replaces them; busy: not now (the editor is open).
 */
export function createKeySync(o) {
  const later = o.later || ((fn, ms) => setTimeout(fn, ms)), cancel = o.cancel || ((id) => clearTimeout(id)), now = o.now || (() => Date.now());
  const busy = o.busy || (() => false), delay = o.delay ?? 1000;
  const defaults = clean(o.defaults);
  let state = load(), timer = null, chain = Promise.resolve();

  function load() {
    try { const s = JSON.parse(o.storage.getItem(SYNC_STORE)); if (s && typeof s.person === 'string' && Array.isArray(s.base)) return s; } catch { /* never synced */ }
    return { person: null, version: null, base: null, changedAt: 0 };
  }
  function keep() { try { o.storage.setItem(SYNC_STORE, JSON.stringify(state)); } catch { /* this page only */ } }
  const local = () => clean(o.read());
  const dirty = () => state.base !== null && !same(local(), state.base);
  const seen = (version, base) => { state.version = version; state.base = base; keep(); };
  const show = (rows) => { if (!same(local(), rows)) o.apply(rows); };
  const queue = (fn) => (chain = chain.then(fn).catch(() => {}));
  const plan = (fn, ms) => { if (timer !== null) cancel(timer); timer = later(() => { timer = null; return queue(fn); }, ms); };

  async function pull() {
    const r = await o.request('GET');
    if (r.ok) await settle(r.data, 0);
  }

  /** What the server says it has, against what is here. */
  async function settle(server, tries) {
    if (busy()) { plan(pull, delay); return; }
    const theirs = server.value ? clean(server.value) : null;
    // the stored keys are another person's (the same browser, another sign-in): they are never sent to this one
    if (state.person !== null && state.person !== server.person) {
      state = { person: server.person, version: server.version, base: theirs || defaults, changedAt: 0 };
      keep(); show(state.base);
      return;
    }
    const known = state.person === null ? null : state.version;
    state.person = server.person;
    const mine = local();
    if (!theirs) {
      seen(0, defaults);
      if (!same(mine, defaults)) await put(mine, tries);
    } else if (server.version === known) {
      if (dirty()) await put(mine, tries);
    } else {
      let rows = theirs;
      if (known === null) { if (!same(mine, defaults)) rows = addOwnKeys(defaults, mine, theirs); }
      else if (dirty()) rows = mergeRows(state.base, mine, theirs, now() - state.changedAt < server.age);
      seen(server.version, theirs);
      show(rows);
      if (!same(rows, theirs)) await put(rows, tries);
    }
  }

  async function put(rows, tries) {
    if (tries > 2) return;          // somebody else saves all the time: the next save or start tries again
    const r = await o.request('POST', { version: state.version, value: rows });
    if (!r.ok) return;
    if (r.data.conflict) await settle(r.data, tries + 1);
    else seen(r.data.version, rows);
  }

  const push = () => (state.person === null || state.version === null ? pull() : dirty() ? put(local(), 0) : undefined);

  return {
    /** Asks the server; resolves when this device and the server agree (or the server is not there). */
    start: () => queue(pull),
    /** The person changed a key: sent a moment later. */
    changed() { state.changedAt = now(); keep(); plan(push, delay); },
    /** The page goes: what waits is sent now, on a request that outlives the page. */
    flush() {
      if (timer === null) return;
      cancel(timer); timer = null;
      if (state.person !== null && dirty()) o.request('POST', { version: state.version, value: local() }, { keepalive: true });
    },
  };
}
