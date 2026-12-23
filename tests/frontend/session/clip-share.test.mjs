// One history for the pages of one browser (no browser): node --test tests/frontend.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createClipHistory } from '../../../src/Remote/Pages/Sessions/clip-history.js';
import { createClipShare, peerEntry, peerMessage } from '../../../src/Remote/Pages/Sessions/clip-share.js';

const ann = '0b9e7c2a-1111-4222-8333-444455556666', ben = '0b9e7c2a-1111-4222-8333-444455557777';
const from = { conn: 'c1', name: 'x', kind: 'rdp' };
const text = (t) => ({ kind: 'text', text: t, from });
const wait = () => new Promise((r) => setTimeout(r, 30));
/** Waits for what must come (a loaded machine is slow); `wait` is only for what must NOT come. */
const until = async (f) => { const end = Date.now() + 5000; while (!f() && Date.now() < end) await new Promise((r) => setTimeout(r, 5)); };

let channels = [];
class Fake {
  constructor(name) { this.name = name; this.onmessage = null; channels.push(this); }
  postMessage(d) { if (this.closed) throw new Error('closed'); for (const c of channels) if (c !== this && c.name === this.name && !c.closed) { const copy = structuredClone(d); setImmediate(() => c.onmessage?.({ data: copy })); } }
  close() { this.closed = true; }
}
const target = () => { const on = {}; return { on, addEventListener: (t, f) => { on[t] = f; }, removeEventListener: (t) => { delete on[t]; }, visibilityState: 'visible', location: { href: 'https://remote.example.com/session/x' } }; };
function page(person = ann, signedIn = async () => true) {
  const history = createClipHistory(), doc = target(), win = target();
  const share = createClipShare({ history, person, Channel: Fake, doc, win, signedIn });
  return { history, share, doc, win, texts: () => history.list().map((e) => e.text) };
}
const fresh = () => { channels = []; };

test('pages of one person share one history, a new page asks for it', async () => {
  fresh();
  const a = page();
  await a.history.add(text('one')); await a.history.add({ kind: 'image', blob: new Blob(['abc'], { type: 'image/png' }), from });
  const b = page(); await until(() => b.history.list().length === 2);
  assert.deepEqual(b.history.list().map((e) => e.kind), ['image', 'text']);
  assert.equal(await b.history.list()[0].blob.text(), 'abc');
  await b.history.add(text('two')); await until(() => a.history.list().length === 3);
  assert.deepEqual(a.texts(), ['two', undefined, 'one']);
  b.history.remove(a.history.list()[2].id); await until(() => a.history.list().length === 2);
  assert.deepEqual(a.texts(), ['two', undefined]);
  a.history.clear(); await until(() => b.history.list().length === 0);
  assert.deepEqual(b.history.list(), []);
});

test('two people on one browser never see each other, and a page without a person shares nothing', async () => {
  fresh();
  const a = page(ann); await a.history.add(text('ann only'));
  const b = page(ben), c = page('');
  await wait();
  await b.history.add(text('ben only')); await c.history.add(text('nobody')); await wait();
  assert.deepEqual([a.texts(), b.texts(), c.texts()], [['ann only'], ['ben only'], ['nobody']]);
});

test("the vault's text is dropped in every page, also when a machine sends it back there", async () => {
  fresh();
  const a = page(), b = page(); await wait();
  await b.history.add(text('pw-1')); await wait();
  await a.history.skip('pw-1'); await wait();
  assert.deepEqual([a.texts(), b.texts()], [[], []]);
  assert.equal(await b.history.add(text('pw-1\r\n')), null);
  const c = page(); await wait();          // a page opened afterwards learns the guard
  assert.equal(await c.history.add(text('pw-1')), null);
});

test('files of a page that goes are gone in the others', async () => {
  fresh();
  const a = page(), b = page();
  await a.history.add({ kind: 'files', name: 'f', ref: 'r', from }); await wait();
  assert.equal(b.history.list()[0].here, false);
  a.win.on.pagehide(); await wait();
  assert.equal(b.history.list()[0].gone, true);
});

test('a sign-out clears every page: by the form, or by the 401 when the page is shown again', async () => {
  fresh();
  const a = page(), b = page();
  await a.history.add(text('x')); await wait();
  a.doc.on.submit({ target: { getAttribute: () => '/connections' } });
  assert.equal(a.texts().length, 1);
  a.doc.on.submit({ target: { getAttribute: () => '/sign-out' } }); await wait();
  assert.deepEqual([a.texts(), b.texts()], [[], []]);
  assert.equal(await b.history.add(text('y')), null);

  fresh();
  let signedIn = true;
  const c = page(ann, async () => signedIn), d = page();
  await c.history.add(text('x')); await wait();
  c.doc.on.visibilitychange(); await wait();
  assert.equal(d.texts().length, 1);
  signedIn = false;
  c.doc.on.visibilitychange(); await wait();
  assert.deepEqual([c.texts(), d.texts()], [[], []]);
});

test('foreign and malformed messages are dropped', async () => {
  fresh();
  const a = page();
  const e = { id: 'abcdefgh-1', kind: 'text', text: 't', from, at: 5 };
  assert.ok(peerEntry(e));
  const png = new Blob(['x'], { type: 'image/png' });
  assert.ok(peerEntry({ id: 'abcdefgh-2', kind: 'image', blob: png, from, at: 5 }));
  const wrong = [null, 'x', { ...e, extra: 1 }, { ...e, kind: 'html' }, { ...e, kind: 'constructor' }, { ...e, text: 7 }, { ...e, text: '' }, { ...e, text: 'x'.repeat(1024 * 1024 + 1) }, { ...e, id: 'short' }, { ...e, at: 'now' },
    { ...e, from: { conn: 'c' } }, { ...e, from: { ...from, more: 1 } }, { ...e, blob: png }, { ...e, kind: 'image', text: undefined }, { id: 'abcdefgh-2', kind: 'image', blob: new Blob(['x'], { type: 'text/html' }), from, at: 5 },
    { id: 'abcdefgh-2', kind: 'image', blob: 'x', from, at: 5 }, { id: 'abcdefgh-3', kind: 'files', name: 'f', gone: 'yes', from, at: 5 }];
  for (const w of wrong) assert.equal(peerEntry(w), null);
  const g = { salt: new Uint8Array(16), hash: new Uint8Array(32), long: false };
  const bad = [{ t: 'nope' }, { t: 'clear' }, { t: 'clear', at: 'x' }, { t: 'skip', g: { ...g, long: 1 } }, { t: 'add', e: { ...e, extra: 1 } }, { t: 'rm', id: 1 }, { t: 'gone', ids: 'x' }, { t: 'skip', g: { ...g, hash: 'x' } }, { t: 'skip', g: { ...g, salt: [] } },
    { t: 'all', to: 'abcdefgh-9', entries: [e, {}], guards: [], removed: [], cleared: 0 }, { t: 'all', to: 'abcdefgh-9', entries: [], guards: [], removed: [1], cleared: 0 }, { t: 'ask' }];
  for (const m of bad) assert.equal(peerMessage(m), null);
  const stranger = new Fake(`rs.clip.${ann}`);
  for (const m of bad) stranger.postMessage(m);
  stranger.postMessage({ t: 'all', to: 'somebody-else', entries: [e], guards: [], removed: [], cleared: 0 });
  await wait();
  assert.deepEqual(a.history.list(), []);
  stranger.postMessage({ t: 'add', e }); await wait();
  assert.equal(a.history.list().length, 1);
});

test('only the first answer is taken', async () => {
  fresh();
  const stranger = new Fake(`rs.clip.${ann}`);
  let asked;
  stranger.onmessage = (ev) => { if (ev.data.t === 'ask') asked = ev.data.key; };
  const a = page(); await wait();
  const entry = (n) => ({ id: 'abcdefgh-' + n, kind: 'text', text: 't' + n, from, at: n });
  stranger.postMessage({ t: 'all', to: asked, entries: [entry(1)], guards: [], removed: [], cleared: 0 });
  stranger.postMessage({ t: 'all', to: asked, entries: [entry(2)], guards: [], removed: [], cleared: 0 });
  await wait();
  assert.deepEqual(a.texts(), ['t1']);
});
