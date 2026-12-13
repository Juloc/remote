// The saved key layout of version 1 moves to version 2 once, the person's own keys kept.
import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.document = { getElementById: () => null };       // i18n.js reads the page's texts; there is none here
const { migrateRows, loadRows, saveRows, normalizeRows, DEFAULT_ROWS } = await import('../../../src/Remote/Pages/Sessions/key-rows.js');

const store = (init = {}) => { const m = new Map(Object.entries(init)); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m }; };
const k = (label, type, value, extra = {}) => ({ label, type, value, ...extra });
const oldLayout = (own = {}) => [
  { id: 'keys', fixed: false, items: [k('Alt', 'mod', 'alt'), k('PgUp', 'chord', 'pageup'), ...(own.keys || [])] },
  { id: 'combos', fixed: false, items: [k('Ctrl+X', 'chord', 'ctrl+x'), ...(own.combos || [])] },
  { id: 'funcs', fixed: false, items: [k('Photo', 'action', 'photo'), ...(own.funcs || [])] },
  { id: 'bar', fixed: true, items: [k('Esc', 'chord', 'esc'), k('Ctrl', 'mod', 'ctrl'), k('Tab', 'chord', 'tab'), k('⌨', 'action', 'keyboard'), k('⛶', 'action', 'fullscreen'), ...(own.bar || [])] },
];
const bar = (rows) => rows.find((r) => r.fixed).items.map((x) => x.value);
const grid = (rows) => rows.find((r) => r.id === 'keys').items.map((x) => x.value);

test('an untouched old layout becomes the new default', () => {
  const m = migrateRows(oldLayout());
  assert.deepEqual(bar(m), ['esc', 'ctrl', 'tab', 'zoomout', 'zoomin', 'clip', 'menu', 'rows', 'keyboard']);
  assert.deepEqual(m.map((r) => r.id), ['keys', 'bar']);
  assert.deepEqual(grid(m), grid(DEFAULT_ROWS));
});
test('own keys of every group are kept, old defaults are not', () => {
  const m = migrateRows(oldLayout({ keys: [k('Snip', 'text', 'hello')], combos: [k('Run', 'chord', 'win+r')], funcs: [k('Mine', 'seq', 'ctrl+a, ctrl+c')], bar: [k('F5', 'chord', 'f5')] }));
  assert.deepEqual(grid(m).slice(-3), ['hello', 'win+r', 'ctrl+a, ctrl+c']);
  assert.equal(bar(m).at(-1), 'f5');
  assert.ok(!grid(m).includes('pageup') && grid(m).filter((v) => v === 'ctrl+x').length === 1 && !grid(m).includes('photo'))       // ctrl+x is a default of the new grid, once;
});
test('a layout that is not version 1 is not migrated', () => {
  assert.equal(migrateRows(null), null); assert.equal(migrateRows([{ id: 'x', items: [] }]), null);
});
test('load: migrates once and keeps it under the new key', () => {
  const s = store({ 'rs.keyrows.v1': JSON.stringify(oldLayout({ keys: [k('Snip', 'text', 'hi')] })) });
  const first = loadRows(s);
  assert.ok(grid(first).includes('hi')); assert.ok(s.m.has('rs.keyrows.v2'));
  // the person deletes the clipboard key from the bar: a later load does not add it again
  const bar2 = first.find((r) => r.fixed); bar2.items = bar2.items.filter((x) => x.value !== 'clip'); saveRows(first, s);
  assert.ok(!bar(loadRows(s)).includes('clip'));
});
test('load: nothing saved or broken gives the default', () => {
  assert.deepEqual(loadRows(store()), DEFAULT_ROWS);
  assert.deepEqual(loadRows(store({ 'rs.keyrows.v2': '{oops' })), DEFAULT_ROWS);
  assert.equal(normalizeRows([{ id: 'keys', items: [] }]), null);
});
