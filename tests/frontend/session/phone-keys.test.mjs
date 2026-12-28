import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_ROW, ROW_ID, CUT, CHOOSER, rowKeys, withEnter, withRow, toggleKey, shownKeys, extraWidth, ownKey, identity } from '../../../src/Remote/Pages/Sessions/phone-keys.js';
import { DEFAULT_ROWS, normalizeRows } from '../../../src/Remote/Pages/Sessions/key-rows.js';
import { parseChord } from '../../../src/Remote/Pages/Sessions/keys-shortcuts.js';
import { sideways } from '../../../src/Remote/Pages/Sessions/phone-land.js';

const names = (keys) => keys.map((k) => k.label);

test('a row made before Enter stood in it gets the key behind Tab, one that has it stays as it is', () => {
  const k = (value, label = value) => ({ label, type: 'chord', value });
  assert.deepEqual(names(withEnter([k('esc'), k('tab'), k('up')])), ['esc', 'tab', 'Enter', 'up']);
  assert.deepEqual(names(withEnter([k('up')])), ['Enter', 'up']);
  assert.deepEqual(names(withEnter([k('up'), k('enter')])), ['up', 'enter']);
});

test('the row as it comes: the plan\'s keys in the plan\'s order', () => {
  assert.deepEqual(names(DEFAULT_ROW), ['Esc', 'Tab', 'Enter', 'Ctrl', 'Alt', '←', '↑', '↓', '→', 'Paste', '|', '/', 'Touch', 'Ctrl+C', 'Del']);
  assert.deepEqual(names(rowKeys(DEFAULT_ROWS)), names(DEFAULT_ROW));
});
test('a row the person changed is kept in the layout, as a fixed row the server and the lists of combinations leave alone', () => {
  const rows = withRow(DEFAULT_ROWS, toggleKey(rowKeys(DEFAULT_ROWS), DEFAULT_ROW[0]));
  const back = normalizeRows(JSON.parse(JSON.stringify(rows)));
  assert.equal(back.find((r) => r.id === ROW_ID).fixed, true);
  assert.equal(back.findIndex((r) => r.fixed), DEFAULT_ROWS.findIndex((r) => r.fixed), 'the old bar stays the first fixed row');
  assert.equal(rowKeys(back)[0].label, 'Tab');
  assert.equal(withRow(back, []).filter((r) => r.id === ROW_ID).length, 1);
});
test('a key goes out and comes back at the end; the same key with another name is the same key', () => {
  const out = toggleKey(DEFAULT_ROW, { label: 'Escape', type: 'chord', value: 'ESC' });
  assert.equal(out.length, DEFAULT_ROW.length - 1);
  assert.equal(toggleKey(out, DEFAULT_ROW[0]).at(-1).label, 'Esc');
});
test('a terminal has no touch mode, a page without photos has no photo key', () => {
  assert.ok(!shownKeys(DEFAULT_ROW, { terminal: true }).some((k) => k.value === 'touchmode'));
  assert.ok(shownKeys(DEFAULT_ROW).some((k) => k.value === 'touchmode'));
  assert.ok(!shownKeys(DEFAULT_ROW, { has: (a) => a !== 'pastetext' }).some((k) => k.value === 'pastetext'));
});
test('the last key that shows is cut: the keys get wider so that it shows to 62 percent', () => {
  const widths = Array(14).fill(32), space = 260, extra = extraWidth(widths, space);
  let used = 0, n = 0;
  while (used + (32 + extra) <= space) { used += 32 + extra; n++; }
  assert.ok(Math.abs((space - used) / (32 + extra) - CUT) < 0.02, `${n} whole keys, then ${(space - used) / (32 + extra)} of the next`);
  assert.equal(extraWidth([30, 30], 200), 0, 'all fit: nothing to widen');
  assert.equal(extraWidth([30], 0), 0);
});
test('every key of the choice can be pressed', () => {
  for (const k of [...CHOOSER.keys, ...CHOOSER.combos]) if (k.type === 'chord') assert.ok(parseChord(k.value).length, k.value);
  assert.equal(new Set([...CHOOSER.keys, ...CHOOSER.combos, ...CHOOSER.actions].map(identity)).size, CHOOSER.keys.length + CHOOSER.combos.length + CHOOSER.actions.length);
});
test('a key of one\'s own: held keys and a typed one; a word nobody can press is none', () => {
  assert.deepEqual(ownKey(['ctrl', 'shift'], 't'), { label: 'Ctrl+Shift+T', type: 'chord', value: 'ctrl+shift+t' });
  assert.deepEqual(ownKey([], 'F5'), { label: 'F5', type: 'chord', value: 'f5' });
  assert.equal(ownKey(['ctrl'], 'nonsensekey'), null);
  assert.equal(ownKey([], '  '), null);
});
test('sideways only when the phone is held so: an open keyboard does not turn it', () => {
  assert.equal(sideways({ width: 812, height: 375, orientation: 'landscape-primary' }), true);
  assert.equal(sideways({ width: 375, height: 360, orientation: 'portrait-primary' }), false);
  assert.equal(sideways({ width: 375, height: 812, orientation: 'portrait-primary' }), false);
});
