// The free action list: which own keys it holds, per connection or per device, and the menu rows.
import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.document = { getElementById: () => null };
const { actionItems, actionMenuItems } = await import('../../../src/Remote/Pages/Sessions/action-list.js');
const { DEFAULT_ROWS, loadRows, saveRows } = await import('../../../src/Remote/Pages/Sessions/key-rows.js');

const store = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) }; };
const ctx = { kind: 'desktop', connId: 'c1' };

test('the defaults hold no action: keys, hold keys, combinations and the fixed bar are not in the list', () => {
  assert.deepEqual(actionItems(DEFAULT_ROWS, ctx), []);
});
test('texts, shortcuts and actions of the grid are listed; a key of another connection is not; the place is given for the editor', () => {
  const st = store(), rows = loadRows(st), keys = rows.find((r) => r.id === 'keys');
  keys.items.push({ label: 'Mail', type: 'text', value: 'me@example.com' }, { label: 'Lock', type: 'seq', value: 'win+l' }, { label: 'Mine', type: 'text', value: 'x', conn: 'c1' }, { label: 'Theirs', type: 'text', value: 'y', conn: 'c2' }, { label: 'Win+R', type: 'chord', value: 'win+r' });
  saveRows(rows, st);
  const list = actionItems(loadRows(st), ctx);
  assert.deepEqual(list.map((x) => x.def.label), ['Mail', 'Lock', 'Mine']);
  assert.deepEqual(list.map((x) => x.here), [false, false, true]);
  assert.equal(loadRows(st)[list[0].ri].items[list[0].i].label, 'Mail');
});
test('the menu: New always, Edit only with actions, the trail names a key kept for this connection', () => {
  const t = (k) => k, calls = [];
  const none = actionMenuItems({ t, actions: [], label: (d) => d.label, press: () => {}, add: () => calls.push('add'), edit: () => {} });
  assert.deepEqual(none.map((x) => x.label), ['rs.js.act_new']);
  const some = actionMenuItems({ t, actions: [{ def: { label: 'A' }, ri: 0, i: 3, here: true }], label: (d) => d.label, press: (d) => calls.push(d.label), add: () => {}, edit: (ri, i) => calls.push([ri, i]) });
  assert.deepEqual(some.map((x) => x.label), ['A', 'rs.js.act_new', 'rs.js.act_edit']);
  assert.equal(some[0].trail, 'rs.js.act_here');
  some[0].run(); some[2].choice.items[0].run();
  assert.deepEqual(calls, ['A', [0, 3]]);
});
