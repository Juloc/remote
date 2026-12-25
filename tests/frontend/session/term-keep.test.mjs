// A kept terminal in the browser (docs/SESSION-KEEP.md): the server says how to get the shell back, the kept output is drawn once and answers nothing, the person's end is told to the server, leaving is not. node --test tests/frontend.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TerminalView } from '../../../src/Remote/Pages/Sessions/terminal.js';

const bytes = (kind, text = '') => new Uint8Array([kind, ...new TextEncoder().encode(text)]);
const socket = () => ({ readyState: 1, sent: [], closed: false, send(m) { this.sent.push([...m]); }, close() { this.closed = true; } });
globalThis.WebSocket ??= { OPEN: 1 };

/** A view without a DOM: only what a message needs. */
function view() {
  const v = Object.create(TerminalView.prototype);
  const writes = [];
  Object.assign(v, {
    opts: {}, held: {}, kept: null, take: null, tmux: false, replaying: false, connected: true, generation: 0, linkTimer: 0, pending: 0, ws: socket(), link: { touchRx() {}, touchTx() {} },
    term: { write: (data, done) => writes.push({ data, done }) }, _watchSecret() {},
  });
  return { v, writes };
}

test('the server says the shell is kept: leaving does not end it, with keeping off or without the message it does, tmux keeps itself', () => {
  const { v } = view();
  assert.equal(v.endsWithPage, true);
  v._onMessage(bytes(5, JSON.stringify({ token: 'tok', keep: 300, handle: 'h1' })), () => {});
  assert.deepEqual(v.kept, { token: 'tok', keep: 300, handle: 'h1' });
  assert.equal(v.endsWithPage, false);
  v.kept = null; v.tmux = true; assert.equal(v.endsWithPage, false);
  v.tmux = false; v.connected = false; assert.equal(v.endsWithPage, false);
});

test('the kept output is drawn once, and nothing xterm answers to it goes to the shell', () => {
  const { v, writes } = view();
  v._onMessage(bytes(7, 'alt\x1b[6n'), () => {});
  assert.equal(writes.length, 1);
  v._typed('\x1b[1;1R');                         // the cursor report of xterm for the kept question
  assert.equal(v.ws.sent.length, 0);
  writes[0].done();
  v._typed('ls');
  assert.equal(v.ws.sent.length, 1);
});

test('the end of the person is told to the server, leaving the page only closes the line', () => {
  const a = view().v; a.kept = { token: 't', keep: 300, handle: 'h' };
  const s = a.ws; a.disconnect();
  assert.deepEqual(s.sent, []); assert.equal(s.closed, true); assert.ok(a.kept);
  const b = view().v; b.kept = { token: 't', keep: 300, handle: 'h' };
  const t = b.ws; b.finish();
  assert.deepEqual(t.sent, [[11]]); assert.equal(t.closed, true); assert.equal(b.kept, null);
});

test('a kept shell without a line is ended through the list', () => {
  const { v } = view(); v.kept = { token: 't', keep: 300, handle: 'h9' }; v.ws = null;
  const asked = []; const before = globalThis.fetch;
  globalThis.fetch = async (url, o) => { asked.push([url, o.body, o.keepalive]); return {}; };
  try { v.finish(); } finally { globalThis.fetch = before; }
  assert.deepEqual(asked, [['/api/remote/kept/end', '{"id":"h9"}', true]]);
});

test('an end of the server leaves nothing to attach to', () => {
  const { v } = view(); v.kept = { token: 't', keep: 300, handle: 'h' }; v.everConnected = true;
  v._onMessage(bytes(3, JSON.stringify({ code: 803, message: 'x' })), () => {});
  assert.equal(v.kept, null);
});

test('the page: the panes end their shells, leaving only closes lines; a kept one is taken before a login is asked; leaving asks only when the shell would end', () => {
  const page = readFileSync(new URL('../../../src/Remote/Pages/Sessions/TerminalPage.js', import.meta.url), 'utf8');
  assert.match(page, /function dropPane[\s\S]{0,200}p\.view\.finish\(\)/);
  assert.match(page, /addEventListener\('pagehide'[^\n]*p\.view\.disconnect\(\)/);
  assert.doesNotMatch(page.slice(page.indexOf("addEventListener('pagehide', () => { rows")), /pagehide'[^\n]*finish/);
  assert.match(page, /if \(spec\.ask && !take && p\.login\.password === undefined\) return askPane/);
  assert.match(page, /if \(leaving \|\| !endsOnLeave\(\)\) return go\(\);/);
  assert.match(page, /'beforeunload', \(e\) => \{ if \(!leaving && endsOnLeave\(\)\)/);
  assert.doesNotMatch(page, /noWayBack/);
});
