// The open sessions of this browser (no browser): node --test tests/frontend.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { peerEntry, createPeers, sessionList } from '../../../src/Remote/Pages/Sessions/session-peers.js';
import { barTools } from '../../../src/Remote/Pages/Sessions/desk-feed.js';

const id = '0b9e7c2a-1111-4222-8333-444455556666';

test('a peer counts only with the exact shape and an address of a session page of this app', () => {
  assert.deepEqual(peerEntry({ t: 'hi', key: 'abcdefgh-1', name: ' Büro-PC ', href: `/session/${id}` }), { key: 'abcdefgh-1', name: 'Büro-PC', href: `/session/${id}` });
  assert.equal(peerEntry({ t: 'hi', key: 'abcdefgh-1', name: 'x', href: 'https://example.com/session/' + id }), null);
  assert.equal(peerEntry({ t: 'hi', key: 'abcdefgh-1', name: 'x', href: 'javascript:alert(1)' }), null);
  assert.equal(peerEntry({ t: 'hi', key: 'short', name: 'x', href: `/session/${id}` }), null);
  assert.equal(peerEntry({ t: 'other', key: 'abcdefgh-1', name: 'x', href: `/session/${id}` }), null);
  assert.equal(peerEntry({ t: 'hi', key: 'abcdefgh-1', name: 7, href: `/session/${id}` }), null);
  assert.equal(Array.from(peerEntry({ t: 'here', key: 'abcdefgh-1', name: 'n'.repeat(200), href: `/session/${id}` }).name).length, 80);
});

test('two pages of one browser see each other; a page that goes is gone', async () => {
  const chans = [];
  class Fake { constructor() { this.onmessage = null; chans.push(this); } postMessage(d) { for (const c of chans) if (c !== this && c.onmessage && !c.closed) queueMicrotask(() => c.onmessage({ data: structuredClone(d) })); } close() { this.closed = true; } }
  globalThis.addEventListener ??= () => {}; globalThis.removeEventListener ??= () => {};
  const a = createPeers({ name: 'A', href: `/session/${id}` }, Fake);
  const b = createPeers({ name: 'B', href: `/session/${id}/terminal` }, Fake);
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(a.list().map((x) => [x.name, x.self]), [['A', true], ['B', false]]);
  assert.deepEqual(b.list().map((x) => [x.name, x.self]), [['B', true], ['A', false]]);
  b.close();
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(a.list().map((x) => x.name), ['A']);
  a.close();
});

test('the bar tools in the order of the reference; no windows tool without an agent, no sound without RDP', () => {
  const t = (k) => k;
  const ids = (x) => x.map((y) => y.id);
  assert.deepEqual(ids(barTools({ t, name: 'Büro-PC', state: 'ok', windows: 3, sound: true })), ['session', 'windows', 'keys', 'view', 'clip', 'sound', 'more']);
  assert.deepEqual(ids(barTools({ t, name: 'x', state: 'ok', windows: null, sound: false })), ['session', 'keys', 'view', 'clip', 'more']);
  assert.deepEqual(ids(barTools({ t, name: 'x', state: 'ok', windows: null, sound: false, files: true, vault: true })), ['session', 'keys', 'view', 'clip', 'files', 'vault', 'more']);
  const s = barTools({ t, name: 'Büro-PC', state: 'bogus', windows: 1200, sound: false });
  assert.equal(s[0].dot, 'off'); assert.equal(s[0].text, 'Büro-PC'); assert.equal(s[1].count, 999);
});

test('another session: its window in the desk, this page goes there outside the desk', () => {
  const asked = [], win = { location: { pathname: '/session/x', search: '', href: '' }, baseDesk: { open: (...a) => { asked.push(a); return !win.phone; } } }, peers = { list: () => [], ask: async () => {} };
  const other = { name: 'Notebook', href: `/session/${id}` };
  sessionList({ name: 'A', inDesk: true }, win, peers).open(other);
  assert.deepEqual(asked, [[`/session/${id}`, 'Notebook']]); assert.equal(win.location.href, '');
  sessionList({ name: 'A', inDesk: false }, win, peers).open(other);
  assert.equal(win.location.href, `/session/${id}`); assert.equal(asked.length, 1);
  win.phone = true; win.location.href = '';          // the desk on a phone opens no second window: this page goes there
  sessionList({ name: 'A', inDesk: true }, win, peers).open(other); assert.equal(win.location.href, `/session/${id}`);
});
