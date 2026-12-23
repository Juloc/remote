// The history through a navigation in one tab (no browser; node's Web Crypto, a made-up key store): node --test tests/frontend.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createClipHistory } from '../../../src/Remote/Pages/Sessions/clip-history.js';
import { createClipKeep, packState, KEEP_PREFIX, MAX_STORED, MAX_KEPT_IMAGE_BYTES } from '../../../src/Remote/Pages/Sessions/clip-keep.js';
import { DeviceKey } from '../../../src/Remote/Pages/Vault/devicekey.js';

const ann = '0b9e7c2a-1111-4222-8333-444455556666', ben = '0b9e7c2a-1111-4222-8333-444455557777';
const from = { conn: 'c1', name: 'x', kind: 'rdp' };
const text = (t) => ({ kind: 'text', text: t, from });
const image = (bytes) => ({ kind: 'image', blob: new Blob([new Uint8Array(bytes)], { type: 'image/png' }), preview: new Blob(['pre'], { type: 'image/png' }), from });
const wait = (ms = 60) => new Promise((r) => setTimeout(r, ms));

const tabStorage = () => { const m = new Map(); return { map: m, get length() { return m.size; }, key: (i) => [...m.keys()][i] ?? null, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
const deviceKey = () => { const m = new Map(); return new DeviceKey({ keyStore: { get: async (n) => m.get(n) ?? null, put: async (n, k) => { m.set(n, k); }, delete: async (n) => { m.delete(n); } } }); };
async function page(storage, key, person = ann) {
  const on = {}, win = { addEventListener: (t, f) => { on[t] = f; }, removeEventListener: (t) => { delete on[t]; } };
  const history = createClipHistory();
  const keep = createClipKeep({ history, person, storage, deviceKey: key, win, delay: 5 });
  await keep.ready;
  return { history, keep, on, saved: async () => { await wait(10); await keep.flush(); }, texts: () => history.list().map((e) => e.text) };
}
const only = (storage) => storage.map.get(KEEP_PREFIX + ann);

test('the next page of the tab has the history, sealed in between', async () => {
  const storage = tabStorage(), key = deviceKey();
  const a = await page(storage, key);
  await a.history.add(text('made-up-command')); await a.history.add(image(100)); await a.history.add({ kind: 'files', name: 'f', ref: '1', from });
  await a.history.skip('secret');
  await a.saved();
  assert.ok(only(storage));
  assert.ok(!only(storage).includes('made-up') && !Buffer.from(only(storage), 'base64').toString().includes('made-up'));
  const b = await page(storage, key);
  assert.deepEqual(b.history.list().map((e) => [e.kind, !!e.gone, e.here]), [['files', true, false], ['image', false, false], ['text', false, false]]);
  assert.equal(b.history.list()[1].blob.size, 100);
  assert.equal(await b.history.add(text('secret')), null);          // the guard came along
});

test('it is written before the page goes', async () => {
  const storage = tabStorage(), key = deviceKey();
  const history = createClipHistory(), on = {};
  const keep = createClipKeep({ history, person: ann, storage, deviceKey: key, win: { addEventListener: (t, f) => { on[t] = f; }, removeEventListener() {} }, delay: 100000 });
  await keep.ready;
  await history.add(text('a'));
  assert.equal(only(storage), undefined);
  await on.beforeunload();
  assert.ok(only(storage));
});

test('what is removed, cleared or forgotten is not in the kept copy', async () => {
  const storage = tabStorage(), key = deviceKey();
  const a = await page(storage, key);
  const first = await a.history.add(text('one')); await a.history.add(text('pw')); await a.saved();
  a.history.remove(first.id);
  assert.equal(only(storage), undefined);          // at once, before the new copy
  a.history.skip('pw');
  assert.equal(only(storage), undefined);
  await a.saved();
  assert.deepEqual((await page(storage, key)).texts(), []);
  await a.history.add(text('two')); await a.saved();
  a.history.clear();
  assert.equal(only(storage), undefined);
  await a.saved();
  const b = await page(storage, key);
  assert.deepEqual(b.texts(), []);
  assert.equal(await b.history.add(text('pw')), null);          // a clear keeps the guards
});

test('a sign-out, another person and another key delete it; a damaged or foreign copy is not taken', async () => {
  const storage = tabStorage(), key = deviceKey();
  const a = await page(storage, key);
  await a.history.add(text('ann')); await a.saved();
  a.history.close();
  assert.equal(storage.map.size, 0);

  const c = await page(storage, key);
  await c.history.add(text('ann')); await c.saved();
  const b = await page(storage, key, ben);
  assert.deepEqual(b.texts(), []);
  assert.equal(only(storage), undefined);

  storage.setItem(KEEP_PREFIX + ann, 'not-sealed');
  assert.deepEqual((await page(storage, key)).texts(), []);
  assert.equal(only(storage), undefined);

  storage.setItem(KEEP_PREFIX + ann, await key.wrap(new TextEncoder().encode(JSON.stringify({ entries: [{ id: 'abcdefgh-1', kind: 'text', text: 't', from, at: 1, extra: 1 }], guards: [], removed: [], cleared: 0 }))));
  assert.deepEqual((await page(storage, key)).texts(), []);

  const d = await page(storage, key);
  await d.history.add(text('x')); await d.saved();
  assert.deepEqual((await page(storage, deviceKey())).texts(), []);
});

test('without crypto or a person nothing is written', async () => {
  const storage = tabStorage();
  for (const [key, person] of [[null, ann], [deviceKey(), '']]) {
    const p = await page(storage, key, person);
    await p.history.add(text('a')); await p.saved();
  }
  assert.equal(storage.map.size, 0);
});

test('pictures up to 1 MB together with their bytes, at most 2 MB in all', async () => {
  const h = createClipHistory();
  await h.add(text('old'.repeat(300000)));
  for (let i = 0; i < 3; i++) await h.add(image(400 * 1024));
  await h.add(text('n'.repeat(400 * 1024)));
  const packed = await packState(h.snapshot()), s = JSON.parse(packed);
  assert.ok(packed.length * 4 / 3 <= MAX_STORED);
  assert.ok(s.entries.reduce((n, e) => n + (e.blob ? Buffer.from(e.blob.data, 'base64').length : 0), 0) <= MAX_KEPT_IMAGE_BYTES);
  assert.deepEqual(s.entries.map((e) => [e.kind, !!e.blob, !!e.preview]), [['text', false, false], ['image', true, true], ['image', true, true], ['image', false, true]]);
});

test('a removal in another page wins over the older kept copy', async () => {
  const storage = tabStorage(), key = deviceKey();
  const a = await page(storage, key);
  const one = await a.history.add(text('one')); await a.saved();
  const b = await page(storage, key);
  await b.history.receive({ type: 'remove', id: one.id });
  await b.saved();
  assert.deepEqual((await page(storage, key)).texts(), []);
});
