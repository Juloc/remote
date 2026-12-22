import { test } from 'node:test';
import assert from 'node:assert/strict';

const { createKeySync, clean, SYNC_STORE } = await import('../../../src/Remote/Pages/Sessions/key-sync.js');
const { DEFAULT_ROWS } = await import('../../../src/Remote/Pages/Sessions/key-rows.js');

const PERSON = '00000000-0000-7000-8000-000000000001', OTHER = '00000000-0000-7000-8000-000000000002';
const copy = (o) => JSON.parse(JSON.stringify(o));
const key = (label, value, type = 'text') => ({ label, type, value });
const grid = (rows) => rows.find((r) => r.id === 'keys').items;
const labels = (rows) => grid(rows).map((k) => k.label);

/** The server's side of /api/remote/key-rows, in memory. */
function server(person = PERSON) {
  const s = { person, version: 0, value: null, at: 0, clock: 1000, down: false, calls: [] };
  const state = (conflict) => ({ person: s.person, version: s.version, value: s.value ? copy(s.value) : undefined, age: s.clock - s.at, conflict });
  s.request = async (method, body, opts) => {
    s.calls.push({ method, keepalive: !!(opts && opts.keepalive) });
    if (s.down) return { ok: false, status: 0, data: {} };
    if (method === 'GET') return { ok: true, data: state(false) };
    if (body.version !== s.version) return { ok: true, data: state(true) };
    s.value = copy(body.value); s.version++; s.at = s.clock;
    return { ok: true, data: { person: s.person, version: s.version, conflict: false } };
  };
  s.posts = () => s.calls.filter((c) => c.method === 'POST').length;
  return s;
}

/** One browser: its storage, its rows and its sync; the debounce timer is run by hand. */
function device(srv, { rows = DEFAULT_ROWS, storage } = {}) {
  const m = storage || new Map();
  const d = { m, rows: copy(rows), applied: 0, editing: false, timers: [] };
  d.sync = createKeySync({
    request: srv.request, defaults: DEFAULT_ROWS,
    storage: { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) },
    read: () => d.rows, apply: (r) => { d.rows = copy(r); d.applied++; }, busy: () => d.editing,
    later: (fn) => { d.timers.push(fn); return fn; }, cancel: (fn) => { d.timers = d.timers.filter((x) => x !== fn); }, now: () => srv.clock,
  });
  d.edit = (fn) => { srv.clock += 10; fn(grid(d.rows)); d.sync.changed(); };
  d.add = (k) => d.edit((items) => items.push(k));
  d.tick = async () => { const due = d.timers.splice(0); for (const fn of due) await fn(); };
  d.reload = () => device(srv, { rows: d.rows, storage: m });
  return d;
}

test('nothing is sent when nothing changed', async () => {
  const s = server(), d = device(s);
  await d.sync.start();
  d.sync.changed(); await d.tick();
  await d.reload().sync.start();
  assert.equal(s.posts(), 0);
  assert.equal(d.applied, 0);
});

test('the first device with own keys uploads them once, another one takes them', async () => {
  const s = server(), a = device(s);
  grid(a.rows).push(key('Hello', 'hello'));
  await a.sync.start();
  assert.equal(s.version, 1);
  await a.reload().sync.start();
  assert.equal(s.posts(), 1);
  const b = device(s);
  await b.sync.start();
  assert.ok(labels(b.rows).includes('Hello'));
  assert.equal(s.posts(), 1);
});

test('a device that never synced keeps its own keys when the server has some already', async () => {
  const s = server(), a = device(s);
  a.add(key('From A', 'a')); await a.sync.start();
  const own = copy(DEFAULT_ROWS); grid(own).push(key('From B', 'b'));
  const b = device(s, { rows: own });
  await b.sync.start();
  assert.ok(labels(b.rows).includes('From A') && labels(b.rows).includes('From B'));
  assert.deepEqual(clean(s.value), clean(b.rows));
});

test('two devices in turn: each sees what the other did, also a removed key', async () => {
  const s = server(), a = device(s), b = device(s);
  await a.sync.start(); await b.sync.start();
  a.add(key('One', '1')); await a.tick();
  const b2 = b.reload(); await b2.sync.start();
  assert.ok(labels(b2.rows).includes('One'));
  b2.edit((items) => items.splice(items.findIndex((k) => k.label === 'One'), 1)); await b2.tick();
  const a2 = a.reload(); await a2.sync.start();
  assert.ok(!labels(a2.rows).includes('One'));
  assert.equal(s.posts(), 2);
});

test('a conflict keeps the keys both added, and the later change of the same key wins', async () => {
  const s = server(), a = device(s);
  a.add(key('Same', 'x')); await a.sync.start();
  const b = device(s); await b.sync.start();
  const rename = (d, label) => d.edit((items) => { items.find((k) => k.value === 'x').label = label; });
  rename(b, 'earlier, B');
  b.add(key('B only', 'b'));
  rename(a, 'later, A'); a.add(key('A only', 'a')); await a.tick();
  await b.tick();                                                  // stale: merged and sent again
  for (const label of ['later, A', 'A only', 'B only']) assert.ok(labels(b.rows).includes(label), label);
  assert.ok(!labels(b.rows).includes('earlier, B'));
  assert.deepEqual(clean(s.value), clean(b.rows));
  assert.equal(grid(b.rows).filter((k) => k.value === 'x').length, 1);

  rename(a, 'older, A');                                           // A has not seen B's merge
  s.clock += 100; rename(b, 'newer, B'); await b.tick();
  await a.tick();
  assert.ok(labels(a.rows).includes('newer, B'));
  assert.ok(labels(a.rows).includes('B only'));
});

test('offline everything stays local and goes out at the next start', async () => {
  const s = server(), a = device(s);
  s.down = true;
  await a.sync.start();
  a.add(key('Away', 'away')); await a.tick();
  assert.equal(s.version, 0);
  assert.ok(labels(a.rows).includes('Away'));
  s.down = false;
  await a.reload().sync.start();
  assert.ok(labels(s.value).includes('Away'));
});

test('a save that failed after a sync is sent at the next start', async () => {
  const s = server(), a = device(s);
  a.add(key('One', '1')); await a.sync.start();
  s.down = true; a.add(key('Two', '2')); await a.tick();
  s.down = false; await a.reload().sync.start();
  assert.ok(labels(s.value).includes('Two'));
  assert.equal(s.version, 2);
});

test('a page that goes sends what waits, on a request that outlives it', async () => {
  const s = server(), a = device(s);
  await a.sync.start();
  a.add(key('Quick', 'q'));
  a.sync.flush();
  await Promise.resolve();
  assert.deepEqual(s.calls.at(-1), { method: 'POST', keepalive: true });
  await a.reload().sync.start();
  assert.equal(s.posts(), 1);
});

test('rows are not swapped under an open editor', async () => {
  const s = server(), a = device(s), b = device(s);
  a.add(key('One', '1')); await a.sync.start();
  b.editing = true; await b.sync.start();
  assert.equal(b.applied, 0);
  b.editing = false; await b.tick();
  assert.ok(labels(b.rows).includes('One'));
});

test('the keys of one person are never sent to another who signs in on the same browser', async () => {
  const s = server(), a = device(s);
  a.add(key('Private', 'p')); await a.sync.start();
  const other = server(OTHER), b = device(other, { rows: a.rows, storage: a.m });
  await b.sync.start();
  assert.equal(other.posts(), 0);
  assert.ok(!labels(b.rows).includes('Private'));
  assert.equal(JSON.parse(a.m.get(SYNC_STORE)).person, OTHER);
});

test('the order of the fields does not count as a change, and a cut emoji is left out', () => {
  const rows = [{ items: [{ value: 'v', type: 'text', label: 'a\ud83d', extra: 1 }], id: 'keys' }];
  assert.deepEqual(clean(rows), [{ id: 'keys', fixed: false, items: [{ label: 'a', type: 'text', value: 'v' }] }]);
});
