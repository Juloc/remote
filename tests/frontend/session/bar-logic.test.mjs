// The decisions of the program bar (no browser): node --test tests/frontend.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stateOf, labelOf, frontWindow, middleAction, menuFor, togglePin, movePin, dropIndex, MAX_BAR_PINS } from '../../../src/Remote/Pages/Sessions/bar-logic.js';

const w = (id, extra = {}) => ({ id, title: 'T' + id, active: false, minimized: false, ...extra });
const g = (windows, extra = {}) => ({ key: 'a.desktop', appId: 'a.desktop', name: 'A', windows, pinned: false, ...extra });
const ids = (rows) => rows.map((r) => r.id);

test('the state of a program: front, running, minimised, pinned and not running', () => {
  assert.equal(stateOf(g([w(1, { active: true })])), 'front');
  assert.equal(stateOf(g([w(1)])), 'running');
  assert.equal(stateOf(g([w(1, { active: true, minimized: true })])), 'minimised');
  assert.equal(stateOf(g([], { pinned: true })), 'idle');
});

test('a screen reader hears the name, the state, the number of windows and the pin', () => {
  const t = (key, p) => (p ? `${key}:${p.n}` : key);
  assert.equal(labelOf(g([w(1), w(2)], { pinned: true }), t), 'A, rs.js.bar_running, rs.js.bar_windows:2, rs.js.bar_pinned');
  assert.equal(labelOf(g([]), t), 'A, rs.js.bar_idle');
});

test('the front window is the active one, else one that is not minimised', () => {
  assert.equal(frontWindow(g([w(1), w(2, { active: true })])).id, 2);
  assert.equal(frontWindow(g([w(1, { minimized: true }), w(2)])).id, 2);
  assert.equal(frontWindow(g([])), null);
});

test('the middle button closes one window, lists several, does nothing when the program does not run', () => {
  assert.equal(middleAction(g([w(1)])), 'close');
  assert.equal(middleAction(g([w(1), w(2)])), 'list');
  assert.equal(middleAction(g([])), 'none');
});

test('the menu of a program', () => {
  assert.deepEqual(ids(menuFor(g([w(1)]))), ['front', 'minimise', 'new', 'pin', 'sep', 'close']);
  assert.deepEqual(ids(menuFor(g([w(1), w(2)]))), ['front', 'minimise', 'new', 'pin', 'sep', 'closeAll']);
  assert.deepEqual(ids(menuFor(g([], { pinned: true }), { order: ['a.desktop'] })), ['start', 'unpin']);
  // a program the agent does not name can be neither started nor pinned
  assert.deepEqual(ids(menuFor(g([w(1)], { appId: undefined }))), ['front', 'minimise', 'sep', 'close']);
  assert.equal(menuFor(g([w(1)]), { full: true }).find((r) => r.id === 'pin').disabled, true);
  const rows = menuFor(g([], { pinned: true }), { order: ['a.desktop', 'b.desktop'] });
  assert.deepEqual(rows.filter((r) => r.id === 'left' || r.id === 'right').map((r) => r.disabled), [true, false]);
});

test('pins: at the end, out again, at most 20, moved within the ends', () => {
  assert.deepEqual(togglePin(['a'], 'b'), ['a', 'b']);
  assert.deepEqual(togglePin(['a', 'b'], 'a'), ['b']);
  const full = Array.from({ length: MAX_BAR_PINS }, (_, i) => 'p' + i);
  assert.equal(togglePin(full, 'new'), full);
  assert.deepEqual(movePin(['a', 'b', 'c'], 'c', 0), ['c', 'a', 'b']);
  assert.deepEqual(movePin(['a', 'b', 'c'], 'a', 9), ['b', 'c', 'a']);
  assert.equal(dropIndex([10, 30, 50], 35), 2);
});
