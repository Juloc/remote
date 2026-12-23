// The history of the clipboard: limits, doubles, the vault's text (no browser): node --test tests/frontend.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createClipHistory, MAX_ENTRIES, MAX_IMAGE_BYTES, MAX_TEXT_BYTES, MAX_GUARDS } from '../../../src/Remote/Pages/Sessions/clip-history.js';

const from = { conn: 'c1', name: 'Büro-PC', kind: 'rdp' };
const text = (t) => ({ kind: 'text', text: t, from });
const image = (bytes) => ({ kind: 'image', blob: new Blob([new Uint8Array(bytes)], { type: 'image/png' }), preview: new Blob(['p'], { type: 'image/png' }), from });
const texts = (h) => h.list().map((e) => e.text);

test('newest first, at most 30, the same text moves to the top', async () => {
  const h = createClipHistory();
  for (let i = 0; i < MAX_ENTRIES + 5; i++) await h.add(text('t' + i));
  assert.equal(h.list().length, MAX_ENTRIES);
  assert.equal(texts(h)[0], 't34'); assert.equal(texts(h).at(-1), 't5');
  await h.add(text('t10'));
  assert.equal(h.list().length, MAX_ENTRIES); assert.equal(texts(h)[0], 't10'); assert.equal(texts(h).filter((t) => t === 't10').length, 1);
});

test('adds keep their order even when not awaited', async () => {
  const h = createClipHistory();
  h.skip('secret');
  await Promise.all([h.add(text('a')), h.add(image(1)), h.add(text('b'))]);
  assert.deepEqual(h.list().map((e) => e.kind + (e.text || '')), ['textb', 'image', 'texta']);
});

test('a text of more than 1 MiB and what is no entry is not kept', async () => {
  const h = createClipHistory();
  assert.equal(await h.add(text('x'.repeat(MAX_TEXT_BYTES + 1))), null);
  assert.equal(await h.add(text('ä'.repeat(MAX_TEXT_BYTES / 2 + 1))), null);
  assert.ok(await h.add(text('x'.repeat(MAX_TEXT_BYTES))));
  for (const bad of [null, {}, { kind: 'text', text: '' }, { kind: 'image' }, { kind: 'files' }]) assert.equal(await h.add(bad), null);
});

test('32 MB of pictures together: the oldest lose their bytes first and stay with their preview', async () => {
  const h = createClipHistory(), mb = 1024 * 1024;
  for (let i = 0; i < 4; i++) await h.add(image(10 * mb));
  const l = h.list();
  assert.deepEqual(l.map((e) => !!e.blob), [true, true, true, false]);
  assert.ok(l[3].preview); assert.equal(l[3].size, 10 * mb);
  assert.ok(l.reduce((n, e) => n + (e.blob?.size || 0), 0) <= MAX_IMAGE_BYTES);
});

test('remove, clear and onChange', async () => {
  const h = createClipHistory(), seen = [];
  const off = h.onChange((e, local) => seen.push([e.type, local]));
  const a = await h.add(text('a')); await h.add(text('b'));
  h.remove(a.id); h.remove('nothing-here');
  assert.deepEqual(texts(h), ['b']);
  h.clear(); assert.deepEqual(h.list(), []);
  off(); await h.add(text('c'));
  assert.deepEqual(seen, [['add', true], ['add', true], ['remove', true], ['clear', true]]);
});

test('an add under way when the history is cleared or closed is dropped', async () => {
  const h = createClipHistory();
  const p = h.add(text('a')); h.clear();
  assert.equal(await p, null);
  const q = h.add(text('b')); h.close();
  assert.equal(await q, null); assert.equal(await h.add(text('c')), null); assert.deepEqual(h.list(), []);
});

test('what the vault copied never enters: before the hash is ready, from the machine with other line ends, also much later', async () => {
  let now = 1000;
  const h = createClipHistory({ now: () => now });
  h.skip('pa\nss');          // not awaited: the add comes first
  assert.equal(await h.add(text('pa\nss')), null);
  assert.equal(await h.add(text('pa\r\nss\u0000')), null);
  now += 30 * 24 * 3600 * 1000;          // a reconnect days later sends the clipboard again
  assert.equal(await h.add(text('pa\nss\n')), null);
  h.clear();
  assert.equal(await h.add(text('pa\nss')), null);
  assert.ok(await h.add(text('other')));
});

test('at most 200 guards, the oldest go', async () => {
  const h = createClipHistory();
  for (let i = 0; i <= MAX_GUARDS; i++) h.skip('pw' + i);
  assert.ok(await h.add(text('pw0')));
  assert.equal(await h.add(text('pw1')), null);
  assert.equal(await h.add(text('pw' + MAX_GUARDS)), null);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(h.snapshot().guards.length, MAX_GUARDS);
});

test('a long secret is guarded too, and a long copy is not taken for a short one', async () => {
  const h = createClipHistory(), long = 'x'.repeat(10000);
  h.skip(long); h.skip('short');
  assert.equal(await h.add(text(long)), null);
  assert.ok(await h.add(text(long + 'y')));
});

test('what was removed or cleared does not come back from an older copy', async () => {
  let now = 100;
  const h = createClipHistory({ now: () => now });
  const a = await h.add(text('a'));
  h.remove(a.id);
  await h.receive({ type: 'add', entry: { ...a } });
  assert.deepEqual(h.list(), []);
  const b = await h.add(text('b'));
  h.clear();
  await h.receive({ type: 'add', entry: { ...b } });
  assert.deepEqual(h.list(), []);
  assert.ok(await h.add(text('new in the same millisecond')));
  assert.equal(h.list().length, 1);
});

test('skip removes what is already there, also when it comes while an add is under way', async () => {
  const h = createClipHistory();
  await h.add(text('secret')); await h.add(text('keep'));
  h.skip('secret');
  assert.deepEqual(texts(h), ['keep']);
  const p = h.add(text('late'));
  await null;
  const s = h.skip('late');
  await p; await s;
  assert.deepEqual(texts(h), ['keep']);
});

test('the text is nowhere in what is told or kept of a skip', async () => {
  const h = createClipHistory(), seen = [];
  h.onChange((e) => seen.push(e));
  await h.skip('very-secret'); await h.skip('very-secret');
  const [a, b] = seen.map((e) => e.guard);
  assert.equal(a.salt.length, 16); assert.equal(a.hash.length, 32);
  assert.notDeepEqual(a.hash, b.hash);          // salted
  assert.ok(!JSON.stringify([seen, h.snapshot()]).includes('very-secret'));
});

test('a browser that cannot hash keeps no text after the vault was used', async () => {
  const h = createClipHistory({ subtle: null });
  await h.skip('secret');
  assert.equal(await h.add(text('secret')), null); assert.equal(await h.add(text('anything')), null);
});

test('files are a note: gone when their session ends, here only in the page that added them', async () => {
  const h = createClipHistory();
  await h.add({ kind: 'files', name: 'a.txt', ref: 'b1', from });
  await h.add({ kind: 'files', name: 'b.txt', ref: 'b1', from: { ...from, conn: 'c2' } });
  await h.receive({ type: 'add', entry: { id: 'peer-0000-1', kind: 'files', name: 'c.txt', from, at: Date.now() } });
  h.sessionEnded('c1');
  assert.deepEqual(h.list().map((e) => [e.name, !!e.gone, e.here]), [['c.txt', false, false], ['b.txt', false, true], ['a.txt', true, true]]);
  h.sessionEnded();
  assert.deepEqual(h.list().map((e) => !!e.gone), [false, true, true]);
  await h.add({ kind: 'files', name: 'b.txt', ref: 'b1', from: { ...from, conn: 'c2' } });
  assert.equal(h.list().length, 3); assert.equal(h.list()[0].gone, undefined);          // the same offer again: one entry
});
