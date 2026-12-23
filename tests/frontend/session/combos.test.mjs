// The combinations of the PC band are keys of the phone's key store: kind-specific defaults, one shared store.
import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.document = { getElementById: () => null };
const { comboItems, isCombo } = await import('../../../src/Remote/Pages/Sessions/combos.js');
const { DEFAULT_ROWS, loadRows, saveRows } = await import('../../../src/Remote/Pages/Sessions/key-rows.js');

const store = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
const values = (rows, kind) => comboItems(rows, { kind, connId: 'c1' }).map((x) => x.def.value);

test('a picture sees its seven defaults, a terminal its six (as in JulOS 0.37)', () => {
  assert.deepEqual(values(DEFAULT_ROWS, 'desktop'), ['ctrl+c', 'ctrl+v', 'ctrl+x', 'ctrl+a', 'ctrl+z', 'ctrl+f', 'alt+tab']);
  assert.deepEqual(values(DEFAULT_ROWS, 'terminal'), ['ctrl+c', 'ctrl+d', 'ctrl+z', 'ctrl+l', 'ctrl+r', 'ctrl+shift+t']);
});
test('hold keys and single keys are no combinations', () => {
  assert.ok(!isCombo({ type: 'mod', value: 'alt' }) && !isCombo({ type: 'chord', value: 'left' }) && isCombo({ type: 'chord', value: 'win+r' }));
});
test('one store: a key added through the phone editor shows in the PC list; a key of one connection stays there', () => {
  const st = store(), rows = loadRows(st);
  const keys = rows.find((r) => r.id === 'keys');
  keys.items.push({ label: 'Run', type: 'chord', value: 'win+r' }, { label: 'Mine', type: 'chord', value: 'ctrl+alt+m', conn: 'c2' });
  saveRows(rows, st);
  const again = loadRows(st);
  assert.ok(values(again, 'desktop').includes('win+r') && values(again, 'terminal').includes('win+r'));
  assert.ok(!values(again, 'desktop').includes('ctrl+alt+m'));
  const hit = comboItems(again, { kind: 'desktop', connId: 'c1' }).find((x) => x.def.value === 'win+r');
  assert.equal(again[hit.ri].items[hit.i].label, 'Run');       // ri and i are the place for the editor
});
