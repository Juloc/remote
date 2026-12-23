// The keys that fit the program in front (no browser): node --test tests/frontend.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { KEY_SETS, fitFor, setById, barModel, hasOwnRow, loadFitOn, saveFitOn } from '../../../src/Remote/Pages/Sessions/key-sets.js';
import { DEFAULT_ROWS } from '../../../src/Remote/Pages/Sessions/key-rows.js';
import { parseChord } from '../../../src/Remote/Pages/Sessions/keys-shortcuts.js';

const bar = DEFAULT_ROWS.find((r) => r.fixed).items;
const win = (cls, more = {}) => [{ id: 1, class: cls, active: true, ...more }];
const idOf = (cls, apps = [], more) => fitFor(win(cls, more), apps, 'en')?.id ?? null;

test('programs by process or class name, as a whole', () => {
  for (const [name, set] of [['WINWORD.EXE', 'word'], ['winword', 'word'], ['libreoffice-writer', 'text'], ['notepad.exe', 'text'], ['Gedit', 'text'], ['firefox', 'browser'], ['msedge.exe', 'browser'], ['chromium-browser', 'browser'],
    ['org.gnome.Nautilus', 'files'], ['explorer.exe', 'files'], ['C:\\Windows\\explorer.exe', 'files'], ['xfce4-terminal', 'terminal'], ['gimp', null], ['firefoxy', null], ['my-explorer', null], ['', null]]) {
    assert.equal(idOf(name), set, name);
  }
});

test('by the program the window belongs to; only the window in front counts', () => {
  assert.equal(idOf('Navigator', [{ id: 'firefox.desktop', name: 'Firefox', wmclass: 'Navigator' }]), 'browser');
  assert.equal(fitFor(win('Navigator'), [{ id: 'firefox.desktop', name: 'Firefox', wmclass: 'navigator' }], 'en').name, 'Firefox');
  assert.equal(fitFor([{ class: 'firefox', active: false }], [], 'en'), null);
  assert.equal(fitFor([{ class: 'firefox', active: true, minimized: true }], [], 'en'), null);
  assert.equal(fitFor(null, null, 'en'), null);
  assert.equal(fitFor([null, { active: true, class: 7, app: {} }], [null, 5], 'en'), null);
  assert.equal(fitFor(win('x', { app: 'firefox' }), [], 'en').name, 'firefox');
});

test("Word's bold on German pages", () => {
  const bold = (lang) => fitFor(win('winword'), [], lang).items.find((i) => i.key === 'rs.js.fit.bold').value;
  assert.equal(bold('de'), 'ctrl+shift+f');
  assert.equal(bold('en'), 'ctrl+b');
});

test('every key of every set can be pressed and has its texts', () => {
  const texts = ['de', 'en'].map((l) => readFileSync(new URL(`../../../src/Remote/Texts/${l}.txt`, import.meta.url), 'utf8'));
  for (const set of KEY_SETS) for (const lang of ['de', 'en']) for (const k of setById(set.id, 'x', lang).items) {
    assert.ok(k.type === 'chord' || k.type === 'mod', k.label);
    if (k.type === 'chord') assert.ok(parseChord(k.value).length >= 1, k.value);
    if (k.key) for (const x of texts) assert.ok(x.includes(`\n${k.key} = `), k.key);
  }
  assert.deepEqual(setById('terminal', 'x', 'en').items.map((k) => k.label), ['Esc', 'Ctrl', 'Tab', '|', '/', '~', '-', '↑', '↓', 'Ctrl+C']);
});

test("without an own row the set takes the row's place, menu and unfold stay", () => {
  const fit = setById('terminal', 'the terminal', 'en');
  const m = barModel({ own: bar, defaults: bar, fit });
  assert.deepEqual([m.pages, m.fitted, m.name], [1, true, 'the terminal']);
  assert.deepEqual(m.items.slice(-2).map((k) => k.value), ['menu', 'rows']);
  assert.equal(m.items.length, fit.items.length + 2);
});

test('an own row stays first; the set is its second page', () => {
  const fit = setById('browser', 'Firefox', 'en');
  const own = [...bar, { label: 'ls', type: 'text', value: 'ls' }];
  assert.equal(hasOwnRow(own, bar), true);
  assert.equal(hasOwnRow([...bar], bar), false);
  const first = barModel({ own, defaults: bar, fit });
  assert.deepEqual([first.pages, first.page, first.fitted, first.items === own, first.name], [2, 0, false, true, '']);
  const second = barModel({ own, defaults: bar, fit, page: 1 });
  assert.deepEqual([second.page, second.fitted, second.name], [1, true, 'Firefox']);
});

test('no set or switched off: the row of today', () => {
  for (const m of [barModel({ own: bar, defaults: bar, fit: null }), barModel({ own: bar, defaults: bar, fit: setById('files', 'x', 'en'), on: false })]) {
    assert.deepEqual([m.pages, m.fitted, m.items === bar], [1, false, true]);
  }
});

test('the switch is kept on this device and is on from the start', () => {
  const kept = new Map(), storage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) };
  assert.equal(loadFitOn(storage), true);
  saveFitOn(storage, false); assert.equal(loadFitOn(storage), false);
  saveFitOn(storage, true); assert.equal(loadFitOn(storage), true);
  const broken = { getItem: () => { throw new Error('no'); }, setItem: () => { throw new Error('no'); } };
  assert.equal(loadFitOn(broken), true);
  saveFitOn(broken, false);
});
