// The session in the JulOS desk with a fake desk (no browser): fast switching between two sessions, a lost link and a reconnect never act on the wrong machine.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDeskLink } from '../../../src/Remote/Pages/Sessions/desk-link.js';

/** A fake desk: it records what a frame told it and lets the test send asks back. Each frame has its own helper, like a real iframe. */
function fakeDesk({ can = ['session', 'bar'] } = {}) {
  const told = new Map(), log = [];
  const frame = () => {
    const on = {};
    const win = { document: { hasFocus: () => win.focused }, focused: true };
    win.baseDesk = {
      hello: () => queueMicrotask(() => on.hello && on.hello({ can })),
      on: (type, fn) => { on[type] = fn; return () => {}; },
      session: (id, name, windows) => { told.set(id, { name, windows }); log.push(['session', id, windows.map((w) => w.id).join(',')]); },
      forget: (id) => { told.delete(id); log.push(['forget', id]); },
      front: (id, w) => log.push(['front', id, w]),
      bar: (tools) => log.push(['bar', tools.map((x) => x.id + (x.count !== undefined ? x.count : '')).join(',')]),
      ask: (m) => on.remote && on.remote(m), tool: (m) => on.tool && on.tool(m), blur: () => on.blur && on.blur(),
    };
    return win;
  };
  return { told, log, frame };
}
const st = (ids, active) => ({ available: true, mode: 'desktop', apps: [], windows: ids.map((id) => ({ id, title: 'w' + id, class: 'app' + id, active: id === active, minimized: false })) });
const ui = () => { const u = { fed: null, title: null, opened: [], closed: 0, pop: { close: () => { u.closed++; } }, setDeskFed: (on) => { u.fed = on; }, setInTitle: (on) => { u.title = on; }, openTool: (id, x) => u.opened.push([id, x]) }; return u; };
const tick = () => new Promise((r) => setTimeout(r, 0));

test('the hello decides: an old desk (no answer) gets nothing, the page keeps its own bars', async () => {
  const win = { document: { hasFocus: () => true }, baseDesk: { open() {}, title() {} } };          // the base helper of today: no on/session/hello
  const u = ui(), acts = [];
  const link = createDeskLink({ conn: 'c1', name: 'A', t: (k) => k, kind: 'rdp', ui: () => u, act: (...x) => acts.push(x) }, win);
  link.connected(); link.windows(st([1], 1));
  assert.equal(u.fed, null); assert.equal(u.title, null); assert.equal(link.session, 'c1.1');
});

test('two sessions switched fast: each desk ask reaches only the frame and machine it was made for', async () => {
  const desk = fakeDesk();
  const ua = ui(), ub = ui(), actsA = [], actsB = [];
  const winA = desk.frame(), winB = desk.frame();
  const a = createDeskLink({ conn: 'conn-a', name: 'Büro-PC', t: (k) => k, kind: 'rdp', ui: () => ua, act: (...x) => actsA.push(x) }, winA);
  const b = createDeskLink({ conn: 'conn-b', name: 'Notebook', t: (k) => k, kind: 'rdp', ui: () => ub, act: (...x) => actsB.push(x) }, winB);
  await tick();
  a.connected(); b.connected();
  a.windows(st([101, 102], 101)); b.windows(st([101, 201], 201));           // both machines have a window 101
  assert.equal(ua.fed, true); assert.equal(ua.title, true);
  assert.deepEqual(desk.told.get('conn-a.1').windows.map((w) => w.id), ['101', '102']);
  assert.deepEqual(desk.told.get('conn-b.1').windows.map((w) => w.id), ['101', '201']);
  // rows of A and B used one after the other, each through its own frame
  winA.baseDesk.ask({ action: 'activate', session: 'conn-a.1', id: '102' });
  winB.baseDesk.ask({ action: 'minimise', session: 'conn-b.1', id: '201' });
  // a row of B that reached frame A (the switch was faster than the menu): dropped, even though A also has a window 101
  winA.baseDesk.ask({ action: 'close', session: 'conn-b.1', id: '101' });
  assert.deepEqual(actsA, [['activate', '102']]);
  assert.deepEqual(actsB, [['minimise', '201']]);
});

test('a lost link forgets the session; asks from before are dropped; the reconnect is a new session', async () => {
  const desk = fakeDesk();
  const u = ui(), acts = [];
  const win = desk.frame();
  const link = createDeskLink({ conn: 'c', name: 'Büro-PC', t: (k) => k, kind: 'rdp', ui: () => u, act: (...x) => acts.push(x) }, win);
  await tick();
  link.connected(); link.windows(st([1, 2], 1));
  assert.ok(desk.told.has('c.1'));
  link.lost();
  assert.equal(desk.told.has('c.1'), false, 'forgotten at once');
  assert.equal(u.fed, false, 'the page shows its own state again');
  win.baseDesk.ask({ action: 'close', session: 'c.1', id: '1' });            // a menu opened before the loss
  assert.deepEqual(acts, []);
  link.connected(); link.windows(st([1, 3], 3));
  assert.ok(desk.told.has('c.2'));
  win.baseDesk.ask({ action: 'close', session: 'c.1', id: '1' });            // still the old session: dropped
  win.baseDesk.ask({ action: 'close', session: 'c.2', id: '2' });            // a window that is gone after the reconnect: dropped
  win.baseDesk.ask({ action: 'close', session: 'c.2', id: '3' });
  assert.deepEqual(acts, [['close', '3']]);
  link.ended();
  win.baseDesk.ask({ action: 'activate', session: 'c.2', id: '3' });
  assert.deepEqual(acts, [['close', '3']]);
});

test('the front window is told only while this frame has the focus, and only when it changed', async () => {
  const desk = fakeDesk();
  const win = desk.frame();
  const link = createDeskLink({ conn: 'c', name: 'n', t: (k) => k, kind: 'vnc', ui: () => ui(), act: () => {} }, win);
  await tick();
  link.connected();
  link.windows(st([1, 2], 1)); link.windows(st([1, 2], 1));
  win.focused = false; link.windows(st([1, 2], 2));
  win.focused = true; link.windows(st([1, 2], 2)); link.windows(st([1, 2], 1));
  assert.deepEqual(desk.log.filter((x) => x[0] === 'front'), [['front', 'c.1', '1'], ['front', 'c.1', '1']]);
  assert.equal(desk.log.filter((x) => x[0] === 'session').length, 4, 'the session at connect (no windows yet), then only changed lists');
});

test('the bar: tools for the title bar, the entries of the bar of the page, a tool press opens the menu under it', async () => {
  const desk = fakeDesk();
  const u = ui(), win = desk.frame();
  const link = createDeskLink({ conn: 'c', name: 'n', t: (k) => k, kind: 'rdp', ui: () => u, act: () => {} }, win);
  await tick();
  link.connected(); link.windows(st([1, 2, 3], 1));
  assert.equal(desk.log.filter((x) => x[0] === 'bar').at(-1)[1], 'session,net,keys,screen,sound,files,clip');
  win.baseDesk.tool({ id: 'screen', x: 512 });
  win.baseDesk.tool({ id: 'screen', x: 'no' });
  assert.deepEqual(u.opened, [['screen', 512]]);
  win.baseDesk.blur();
  assert.equal(u.closed, 1, 'another window in front: the menu closes');
});

test('a desk that takes only the session keeps the bar in the frame', async () => {
  const desk = fakeDesk({ can: ['session'] });
  const u = ui();
  const link = createDeskLink({ conn: 'c', name: 'n', t: (k) => k, kind: 'rdp', ui: () => u, act: () => {} }, desk.frame());
  await tick();
  link.connected();
  assert.equal(u.title, false); assert.equal(u.fed, true);
  assert.equal(desk.log.some((x) => x[0] === 'bar'), false);
});

test('in full screen of the page the bar stands in the page, afterwards in the title bar again', async () => {
  const d = fakeDesk(), win = d.frame(), u = ui(), link = createDeskLink({ conn: 'c', name: 'n', t: (x) => x, kind: 'rdp', ui: () => u, act: () => {} }, win);
  await tick(); assert.equal(u.title, true);
  link.full(true); assert.equal(u.title, false);
  link.full(false); assert.equal(u.title, true);
});
