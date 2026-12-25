// What a session tells the JulOS desk and what it takes back (no browser): node --test tests/frontend.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { barTools, deskWindows, acceptAsk, sessionId, windowId, programId, feedSignature, launchable, MAX_WINDOWS } from '../../../src/Remote/Pages/Sessions/desk-feed.js';

const groups = [
  { key: 'class:xfce4-terminal', name: 'Terminal', windows: [{ id: 101, title: 'Terminal', active: true, minimized: false }] },
  { key: 'thunar.desktop', name: 'Files', windows: [{ id: 102, title: '', active: false, minimized: false }, { id: 103, title: 'Notes', active: false, minimized: true }] },
];

test('the windows of the machine as the desk takes them, the front one named', () => {
  const r = deskWindows(groups);
  assert.deepEqual(r.windows, [
    { id: '101', app: 'class:xfce4-terminal', title: 'Terminal', min: false },
    { id: '102', app: 'thunar.desktop', title: 'Files', min: false },
    { id: '103', app: 'thunar.desktop', title: 'Notes', min: true },
  ]);
  assert.equal(r.front, '101');
});

test('foreign ids and titles: no window without a whole-number id, control signs and long titles cut', () => {
  const r = deskWindows([{ key: 'Evil App/../x', name: 'x', windows: [{ id: '../../x' }, { id: -1 }, { id: 1.5 }, { id: 7, title: 'a\u0000b\u2028' + 'z'.repeat(300) }, { id: 7, title: 'twice' }] }, null, { windows: 'no' }]);
  assert.equal(r.windows.length, 1);
  assert.equal(r.windows[0].id, '7');
  assert.equal(r.windows[0].app, 'evil-app-..-x');
  assert.ok(r.windows[0].title.startsWith('a b'));
  assert.equal(Array.from(r.windows[0].title).length <= 120, true);
  assert.equal(windowId('7'), null); assert.equal(programId(''), 'app');
});

test('at most MAX_WINDOWS windows', () => {
  const many = [{ key: 'k', name: 'n', windows: Array.from({ length: 100 }, (_, i) => ({ id: i })) }];
  assert.equal(deskWindows(many).windows.length, MAX_WINDOWS);
});

test('a minimised active window is not the front one', () => {
  assert.equal(deskWindows([{ key: 'k', name: 'n', windows: [{ id: 1, active: true, minimized: true }] }]).front, '');
});

test('session ids change on every connect', () => {
  const c = '0b9e7c2a-1111-4222-8333-444455556666';
  assert.equal(sessionId(c, 1), c + '.1');
  assert.notEqual(sessionId(c, 1), sessionId(c, 2));
  assert.equal(sessionId('a b', 1), null);
});

test('an ask counts only for the current session and a window of the last list', () => {
  const current = { session: 'c.2', windows: ['101', '102'] };
  assert.deepEqual(acceptAsk({ action: 'activate', session: 'c.2', id: '101' }, current), { action: 'activate', id: '101' });
  assert.deepEqual(acceptAsk({ action: 'minimise', session: 'c.2', id: '102' }, current), { action: 'minimise', id: '102' });
  assert.equal(acceptAsk({ action: 'activate', session: 'c.1', id: '101' }, current), null, 'a menu from before the reconnect');
  assert.equal(acceptAsk({ action: 'activate', session: 'other.2', id: '101' }, current), null, 'another session (fast switching)');
  assert.equal(acceptAsk({ action: 'close', session: 'c.2', id: '103' }, current), null, 'a window that closed');
  assert.equal(acceptAsk({ action: 'launch', session: 'c.2', id: '101' }, current), null, 'no other action');
  assert.equal(acceptAsk({ action: 'close', session: 'c.2', id: 101 }, current), null, 'the id is text');
  assert.equal(acceptAsk({ action: 'activate', session: 'c.2', id: '101' }, { session: '', windows: ['101'] }), null, 'the link is down');
  assert.equal(acceptAsk(null, current), null);
});

test('the same list gives the same signature', () => {
  const a = deskWindows(groups), b = deskWindows(structuredClone(groups));
  assert.equal(feedSignature('s', 'n', a), feedSignature('s', 'n', b));
  assert.notEqual(feedSignature('s', 'n', a), feedSignature('s.2', 'n', a));
});

test('launch: only a program the agent named, for the current session', () => {
  const apps = launchable([{ key: 'thunar.desktop', appId: 'thunar.desktop', windows: [] }, { key: 'class:xterm', windows: [] }], [{ id: 'Mousepad.desktop', name: 'Mousepad' }]);
  const current = { session: 'c.2', windows: [], apps };
  assert.deepEqual(acceptAsk({ action: 'launch', session: 'c.2', app: 'thunar.desktop' }, current), { action: 'launch', app: 'thunar.desktop' });
  assert.deepEqual(acceptAsk({ action: 'launch', session: 'c.2', app: 'mousepad.desktop' }, current), { action: 'launch', app: 'Mousepad.desktop' }, 'the agent gets its own id back');
  assert.equal(acceptAsk({ action: 'launch', session: 'c.2', app: 'class:xterm' }, current), null, 'a window class alone cannot be started');
  assert.equal(acceptAsk({ action: 'launch', session: 'c.1', app: 'thunar.desktop' }, current), null, 'an old session');
  assert.equal(acceptAsk({ action: 'launch', session: 'c.2', app: '../x' }, current), null);
});

test('the load of the machine: each number with its own colour; a narrow window shows the menus as signs, so the numbers stay', () => {
  const live = { load: [{ id: 'cpu', label: 'CPU', percent: 23, tone: '' }, { id: 'disk', label: 'Platte', percent: 95, tone: 'bad' }], loadTitle: 'all of it', numbers: '5 ms' };
  const bar = (width, numbers = '5 ms') => barTools({ t: (k) => 'Word ' + k.slice(-4), name: 'Box', state: 'ok', kind: 'ssh', rich: true, live: { ...live, numbers }, width });
  const wide = bar(1600), narrow = bar(700);
  assert.deepEqual(wide.filter((x) => x.end).map((x) => [x.id, x.text, x.tone]), [['load-cpu', 'CPU 23 %', undefined], ['load-disk', 'Platte 95 %', 'bad'], ['numbers', '5 ms', undefined]]);
  assert.ok(wide.every((x) => x.text)); assert.deepEqual(narrow.filter((x) => !x.text).map((x) => x.id), ['net', 'keys', 'term', 'files', 'clip']);
  assert.ok(narrow.filter((x) => !x.text).every((x) => x.label && !('text' in x)));
  assert.deepEqual(bar(560).filter((x) => x.end).map((x) => x.id), ['load-cpu', 'load-disk'], 'very narrow: the load stays longest');
  // the numbers change all the time: the words do not come and go with them
  for (let w = 700; w < 1600; w += 20) assert.equal(!!bar(w)[1].text, !!bar(w, '1.045 ms')[1].text);
  assert.ok(barTools({ t: (k) => k, name: 'Box', state: 'ok', kind: 'ssh', rich: false, live, width: 300 }).every((x) => x.text && !x.end), 'an older desk gets what it knows');
});
test('a desk that can tray and meter: one bar of menus with the open one marked, the load as sizes with bars', () => {
  const live = { open: 'keys', load: [{ id: 'cpu', label: 'CPU', percent: 23, text: '23 %' }, { id: 'ram', label: 'RAM', percent: 45, text: '9,5 / 21 GB' }, { id: 'disk', label: 'Platte', percent: 81, text: '118 / 147 GB', tone: 'warn' }], loadTitle: 'all', numbers: '17 ms', tone: '' };
  const bar = (width, more = {}) => barTools({ t: (k) => 'Word ' + k.slice(-4), name: 'Box', state: 'ok', kind: 'rdp', rich: true, tray: true, meter: true, live: { ...live, ...more }, width });
  const wide = bar(1440), menus = wide.filter((x) => x.tray === 'menu');
  assert.equal(menus[0].icon, 'plug', 'the sign of the page; an older desk knows only wifi');
  assert.equal(menus.length, 6); assert.deepEqual(menus.filter((x) => x.open).map((x) => x.id), ['keys']);
  assert.deepEqual(wide.filter((x) => x.end).map((x) => [x.id, x.icon, x.text, x.meter, x.tone]), [['load-cpu', 'cpu', '23 %', 23, undefined], ['load-ram', 'memory', '9,5 / 21 GB', 45, undefined], ['load-disk', 'disk', '118 / 147 GB', 81, 'warn']]);
  assert.ok(bar(2000, { tone: 'warn' }).some((x) => x.id === 'numbers'), 'a slow line shows its numbers');
  const slim = bar(560); assert.deepEqual(slim.filter((x) => x.end).map((x) => x.id), ['load-cpu']); assert.ok(slim.filter((x) => x.tray).every((x) => !x.text && x.label));
  assert.ok(barTools({ t: (k) => k, name: 'Box', state: 'ok', kind: 'rdp', rich: true, live, width: 2000 }).every((x) => x.tray === undefined && x.meter === undefined && x.open === undefined), 'a desk that does not name them gets none of it');
});
test('a desk that can give folds alone: it gets everything, however narrow, with the order in which it goes', () => {
  const load = [{ id: 'cpu', label: 'CPU', percent: 23, text: '23 %' }, { id: 'ram', label: 'RAM', percent: 45, text: '9,5 / 21 GB' }, { id: 'disk', label: 'Platte', percent: 81, text: '118 / 147 GB' }];
  const bar = (more, width = 300) => barTools({ t: (k) => 'Word ' + k.slice(-4), name: 'Box', state: 'ok', kind: 'rdp', rich: true, tray: true, meter: true, live: { load, loadTitle: 'all', numbers: '17 ms', tone: '' }, width, ...more });
  const all = bar({ give: true }); assert.deepEqual(all, bar({ give: true }, 1500));
  assert.deepEqual(all.filter((x) => x.end).map((x) => [x.id, x.give]), [['load-cpu', undefined], ['load-ram', 2], ['load-disk', 1]]); assert.ok(all.filter((x) => x.tray).every((x) => x.text));
  assert.ok(bar({}, 3000).every((x) => x.give === undefined), 'only for a desk that names it'); assert.ok(bar({}).length < all.length, 'for any other we fold ourselves');
});

test('a wide window names each load beside its value, as the approved form; a narrower one shows the value alone', () => {
  const a = { t: (k) => k, name: 'A', kind: 'rdp', state: 'ok', rich: true, tray: true, meter: true, give: true, live: { load: [{ id: 'cpu', label: 'CPU', percent: 23, text: '23 %' }], loadTitle: 'x' } };
  const text = (width) => barTools({ ...a, width }).find((x) => x.id === 'load-cpu').text;
  assert.equal(text(1360), '23 %');
  assert.equal(text(2480), 'CPU 23 %');
});
