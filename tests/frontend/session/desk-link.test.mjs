// The session in the JulOS desk with a fake desk (no browser): fast switching between two sessions, a lost link and a reconnect never act on the wrong machine.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDeskLink } from '../../../src/Remote/Pages/Sessions/desk-link.js';
import { barTools } from '../../../src/Remote/Pages/Sessions/desk-feed.js';

/** A fake desk: it records what a frame told it and lets the test send asks back. Each frame has its own helper, like a real iframe. */
function fakeDesk({ can = ['session', 'bar'] } = {}) {
  const told = new Map(), log = [];
  const frame = () => {
    const on = {};
    const win = { document: { hasFocus: () => win.focused }, focused: true };
    win.baseDesk = {
      hello: () => queueMicrotask(() => on.hello && on.hello({ can })),
      on: (type, fn) => { on[type] = fn; return () => {}; },
      session: (id, name, windows, pins, more) => { told.set(id, { name, windows, ...(more ? { pins, ...more } : {}) }); log.push(['session', id, windows.map((w) => w.id).join(',')]); },
      forget: (id) => { told.delete(id); log.push(['forget', id]); },
      front: (id, w) => log.push(['front', id, w]),
      bar: (tools) => log.push(['bar', tools.map((x) => x.id + (x.count !== undefined ? x.count : '')).join(',')]),
      sizing: (v) => on.sizing && on.sizing({ on: v }), ask: (m) => on.remote && on.remote(m), tool: (m) => on.tool && on.tool(m), blur: () => on.blur && on.blur(),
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

const PNG = 'iVBORw0KGgo=';
test('groups: the desk gets the way back, the mark, names and pictures; pinned programs first; the asks for the whole session', async () => {
  const desk = fakeDesk({ can: ['session', 'bar', 'groups'] }), win = desk.frame(), acts = [];
  let pins = ['calc.desktop'];
  const link = createDeskLink({ conn: 'c', name: 'Studio-PC', t: (k) => k, kind: 'rdp', ui: () => ui(), path: '/session/c', colour: '4', label: 'SP', pins: () => pins, act: (...x) => acts.push(x) }, win);
  await tick(); link.connected();
  assert.deepEqual(desk.told.get('c.1').mark, { colour: 4, label: 'SP', kind: 'desktop' });
  const apps = [{ id: 'thunar.desktop', name: 'Dateien', wmclass: 'Thunar', icon: PNG }, { id: 'calc.desktop', name: 'Rechner', icon: 'no picture' }, { id: 'a.desktop', name: 'Ablage' }];
  link.windows({ available: true, apps, windows: [{ id: 7, class: 'Thunar', title: 'Bilder', active: true }] });
  const m = desk.told.get('c.1');
  assert.equal(m.path, '/session/c'); assert.deepEqual(m.windows, [{ id: '7', app: 'thunar.desktop', title: 'Bilder', min: false }]);
  assert.deepEqual(m.pins, [{ app: 'calc.desktop', title: 'Rechner' }]);
  assert.deepEqual(m.programs, [{ app: 'calc.desktop', name: 'Rechner' }, { app: 'thunar.desktop', name: 'Dateien', icon: 'data:image/png;base64,' + PNG }, { app: 'a.desktop', name: 'Ablage' }]);
  const ask = (x) => win.baseDesk.ask({ session: 'c.1', ...x });
  ask({ action: 'cad' }); ask({ action: 'again' }); ask({ action: 'end' }); ask({ action: 'pin', app: 'a.desktop', on: true }); ask({ action: 'order', apps: ['a.desktop', 'made.up', 'calc.desktop'] });
  ask({ action: 'pin', app: 'made.up', on: true }); ask({ action: 'pin', app: 'a.desktop' }); win.baseDesk.ask({ action: 'cad', session: 'other.1' });
  assert.deepEqual(acts, [['cad', { action: 'cad' }], ['again', { action: 'again' }], ['end', { action: 'end' }], ['pin', { action: 'pin', app: 'a.desktop', on: true }], ['order', { action: 'order', apps: ['a.desktop', 'calc.desktop'] }]]);
});

test('groups: a lost line leaves the mark, and the same session comes back; only its end takes it away', async () => {
  const desk = fakeDesk({ can: ['session', 'groups'] }), win = desk.frame(), acts = [];
  const link = createDeskLink({ conn: 'c', name: 'n', t: (k) => k, kind: 'rdp', ui: () => ui(), path: '/session/c', colour: '', label: '', act: (...x) => acts.push(x) }, win);
  await tick(); link.connected(); link.windows(st([1], 1)); link.lost();
  assert.deepEqual(desk.told.get('c.1').windows, []); assert.deepEqual(desk.told.get('c.1').mark, { label: '', kind: 'desktop' });
  win.baseDesk.ask({ action: 'close', session: 'c.1', id: '1' }); assert.deepEqual(acts, []);
  link.connected(); link.windows(st([1], 1)); assert.deepEqual([...desk.told.keys()], ['c.1']);
  link.ended(); assert.equal(desk.told.size, 0);
  link.connected(); assert.deepEqual([...desk.told.keys()], ['c.2']);
});

test('groups: a terminal shows its tabs from two on, not the windows of its machine', async () => {
  const desk = fakeDesk({ can: ['session', 'groups'] }), win = desk.frame(), acts = [];
  const link = createDeskLink({ conn: 't', name: 'n', t: (k) => k, kind: 'ssh', ui: () => ui(), path: '/session/t', colour: '1', label: 'n', act: (...x) => acts.push(x) }, win);
  await tick(); link.tabs([{ id: 'tab1', title: 'bash' }], 'tab1'); link.connected(); link.windows(st([1], 1));
  assert.deepEqual(desk.told.get('t.1').windows, []); assert.equal(desk.told.get('t.1').mark.kind, 'terminal');
  link.tabs([{ id: 'tab1', title: 'bash' }, { id: 'tab2', title: 'top' }], 'tab2');
  assert.deepEqual(desk.told.get('t.1').windows.map((w) => w.id + w.title), ['tab1bash', 'tab2top']); assert.deepEqual(desk.log.at(-1), ['front', 't.1', 'tab2']);
  win.baseDesk.ask({ action: 'activate', session: 't.1', id: 'tab1' }); assert.deepEqual(acts, [['activate', 'tab1']]);
});

test('a desk with groups draws the mark, the numbers and the signs; an older one gets no name it does not know', () => {
  const t = (k) => k, live = { numbers: '18 ms', tone: 'warn', keys: true, mic: true, sound: false, part: 0.464 }, mark = { colour: 4, label: 'DEV', kind: 'desktop' };
  const rich = Object.fromEntries(barTools({ t, name: 'Dev', kind: 'rdp', state: 'ok', rich: true, mark, live }).map((x) => [x.id, x]));
  assert.deepEqual([rich.session.mark, rich.session.dot], [mark, undefined]); assert.equal(rich.net.icon, 'wifi'); assert.equal(rich.keys.on, true); assert.equal(rich.sound.dot, 'rec'); assert.equal(rich.sound.icon, 'volume-off'); assert.equal(rich.files.part, 46);
  assert.deepEqual([rich.numbers.text, rich.numbers.end, rich.numbers.tone], ['18 ms', true, 'warn']);
  const old = barTools({ t, name: 'Dev', kind: 'ssh', state: 'warn', live }); assert.equal(old[0].dot, 'warn');
  for (const x of old) assert.ok(x.icon === undefined || ['keyboard', 'monitor', 'clipboard', 'folder', 'volume'].includes(x.icon), x.icon); assert.ok(!old.some((x) => x.id === 'numbers' || 'on' in x || 'part' in x));
});

test('a desk that says an edge is dragged: the page hears its start and its end', async () => {
  const desk = fakeDesk(), got = [], win = desk.frame();
  createDeskLink({ conn: 'c', name: 'A', t: (k) => k, kind: 'rdp', ui: () => ui(), act: () => {}, sizing: (v) => got.push(v) }, win);
  await tick();
  win.baseDesk.sizing(true); win.baseDesk.sizing(false);
  assert.deepEqual(got, [true, false]);
});
