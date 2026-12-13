// The combinations of the PC band are keys of the phone's key store: kind-specific defaults, one shared store.
import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.document = { getElementById: () => null };
const { comboItems, isCombo } = await import('../../../src/Remote/Pages/Sessions/combos.js');
const { DEFAULT_ROWS, loadRows, saveRows } = await import('../../../src/Remote/Pages/Sessions/key-rows.js');
const { pick, rowItem, viewItems, soundItems, comboMenuItems, windowsItems } = await import('../../../src/Remote/Pages/Sessions/pc-menus.js');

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
test('the menu items: combos then New, Edit, Reset; an empty list says so', () => {
  const t = (k) => k, combos = comboItems(DEFAULT_ROWS, { kind: 'terminal', connId: 'c1' });
  const items = comboMenuItems({ t, combos, label: (d) => d.label, press() {}, add() {}, edit() {}, reset() {} });
  assert.deepEqual(items.map((i) => i.label || (i.sep ? '-' : '?')).slice(-4), ['-', 'rs.js.combo_new', 'rs.js.combo_edit', 'rs.js.combo_reset']);
  assert.equal(items.find((i) => i.label === 'rs.js.combo_edit').choice.items.length, 6);
  assert.equal(comboMenuItems({ t, combos: [], label() {}, press() {}, add() {}, edit() {}, reset() {} })[0].disabled, true);
});
test('the View menu of a picture: zoom row, fit, then resolution, frame rate, speed, the performance line; a fixed resolution greys the zoom', () => {
  const t = (k) => k, rows = [{ id: 'frameRate', kind: 'choice', label: 'F', value: 'auto', items: [] }, { id: 'resolution', kind: 'choice', label: 'R', value: 'x', items: [] }, { id: 'performance', kind: 'switch', label: 'P', on: () => true, toggle() {} }, { id: 'sound', kind: 'switch', label: 'S', on: () => false, toggle() {} }];
  const mk = (fixed) => viewItems({ kind: 'rdp', t, zoom: { percent: 100, fixed, step() {}, set() {}, fit() {} }, rows, perf: { on: () => false, toggle() {} } });
  const v = mk(false);
  assert.ok(v[0].zoom && !v[0].zoom.stepsDisabled && v[1].label === 'rs.js.zoom_fit' && !v[1].disabled);
  assert.deepEqual(v.slice(3).map((i) => i.label), ['R', 'F', 'P', 'rs.js.perf_line']);        // the order of the menu, "sound" is not in View
  const f = mk(true);
  assert.ok(f[0].zoom.stepsDisabled && f[0].zoom.presets.every((p) => p.disabled && !p.checked) && f[1].disabled);
});
test('the View menu of a terminal: font smaller, larger, reset, search', () => {
  const v = viewItems({ kind: 'ssh', t: (k) => k, font: { smaller() {}, larger() {}, reset() {}, search() {} } });
  assert.deepEqual(v.filter((i) => i.label).map((i) => i.label), ['rs.js.font_smaller', 'rs.js.font_larger', 'rs.js.font_reset', 'rs.js.search']);
});
test('the View menu of a terminal with an edit part: Copy (greyed without a selection) and Paste come first', () => {
  const mk = (has) => viewItems({ kind: 'ssh', t: (k) => k, font: { smaller() {}, larger() {}, reset() {}, search() {} }, edit: { has: () => has, copy() {}, paste() {} } });
  assert.deepEqual(mk(false).filter((i) => i.label).slice(0, 2).map((i) => [i.label, !!i.disabled]), [['rs.js.copy', true], ['rs.js.paste', false]]);
  assert.equal(mk(true)[0].disabled, false);
});
test('the Sound menu: sound, volume, microphone only when the page offers the row', () => {
  const t = (k) => k, r = (id) => ({ id, kind: id === 'volume' ? 'choice' : 'switch', label: id, value: '100 %', items: [], on: () => true, toggle() {} });
  assert.deepEqual(soundItems({ t, rows: [r('sound'), r('volume'), r('performance')] }).map((i) => i.label), ['sound', 'volume']);
  assert.deepEqual(soundItems({ t, rows: [r('sound'), r('volume'), r('mic')] }).map((i) => i.label), ['sound', 'volume', 'mic']);
  assert.deepEqual(pick([r('a')], ['b', 'a']).map((x) => x.id), ['a']);
  assert.equal(rowItem(r('sound'), t).trail, 'rs.js.set_on');
});
test('the Windows menu: mode switch, start a program, the open windows; without an agent one grey row', () => {
  const t = (k) => k;
  const st = { available: true, mode: 'desktop', windows: [{ id: 1, title: 'Notes', active: true }, { id: 2, title: 'Mail', minimized: true }] };
  const items = windowsItems({ t, state: st, setMode() {}, loadApps: async () => [], launch() {}, activate() {} });
  assert.equal(items[0].label, 'rs.js.win_mode_apps');
  assert.ok(items[1].lazy);
  assert.deepEqual(items.slice(-2).map((i) => [i.label, !!i.checked, i.trail]), [['Notes', true, undefined], ['Mail', false, 'rs.js.win_min']]);
  assert.equal(windowsItems({ t, state: { available: false } })[0].disabled, true);
});
test('the View menu of a terminal with tabs: new tab, splits, close pane or tab', async () => {
  const { layoutItems } = await import('../../../src/Remote/Pages/Sessions/pc-menus.js');
  const mk = (o) => layoutItems({ canAdd: () => true, canSplit: () => true, add() {}, split() {}, count: () => 1, panes: () => 1, closePane() {}, closeTab() {}, ...o }, (k) => k).filter((i) => i.label);
  assert.deepEqual(mk({}).map((i) => i.label), ['rs.js.tab_new', 'rs.js.pane_right', 'rs.js.pane_down']);
  assert.deepEqual(mk({ count: () => 2 }).map((i) => i.label).slice(-1), ['rs.js.tab_close']);
  assert.deepEqual(mk({ panes: () => 2 }).map((i) => i.label).slice(-1), ['rs.js.pane_close']);
  assert.ok(mk({ canAdd: () => false, canSplit: () => false }).slice(0, 3).every((i) => i.disabled));
});
