import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SIGNS } from '../../../src/Remote/Pages/Sessions/session-signs.js';
import { readFileSync } from 'node:fs';
import { MENUS, menusOf, entriesOf, linkNumbers, KEY_GRID, CHOICES, HOLD_KEYS } from '../../../src/Remote/Pages/Sessions/session-actions.js';

const read = (p) => readFileSync(new URL('../../../src/Remote/' + p, import.meta.url), 'utf8');
const ids = (menu, o) => entriesOf(menu, o).map((x) => x.id || '-');

test('the menus of a picture and of a terminal, in the plan\'s order', () => {
  assert.deepEqual(menusOf({ kind: 'rdp' }).map((m) => m.id), ['net', 'keys', 'screen', 'sound', 'files', 'clip']);
  assert.deepEqual(menusOf({ kind: 'vnc' }).map((m) => m.id), ['net', 'keys', 'screen', 'files', 'clip']);
  assert.deepEqual(menusOf({ kind: 'ssh' }).map((m) => m.id), ['net', 'keys', 'term', 'files', 'clip']);
  assert.deepEqual(menusOf({ kind: 'ssh', device: 'phone' }).map((m) => [m.id, m.off]), [['net', false], ['keys', false], ['term', false], ['sound', true], ['files', false], ['clip', false]]);
});

test('the connection menu: the order of the plan, each device its own way for the numbers', () => {
  assert.deepEqual(ids('net', { kind: 'rdp' }), ['numbers', 'numbersMode', 'reconnect', 'extra', 'onPhone', 'programs', 'password', '-', 'notes', 'edit', 'diag', '-', 'disconnect', 'logout']);
  assert.deepEqual(ids('net', { kind: 'rdp', device: 'phone' }).slice(0, 2), ['numbers', 'numbersTop']);
});

test('what a page cannot do is left out, with its heading and its line', () => {
  assert.deepEqual(ids('keys', { kind: 'ssh', can: (id) => id === 'grid' }), ['grid']);
  assert.deepEqual(ids('keys', { kind: 'ssh', can: (id) => id === 'hold' }), ['holdHead', 'hold']);
  assert.deepEqual(ids('net', { kind: 'rdp', can: (id) => id === 'reconnect' || id === 'disconnect' }), ['reconnect', '-', 'disconnect']);
});

test('every text and every sign of the list exists', () => {
  const de = read('Texts/de.txt'), en = read('Texts/en.txt');
  const keyOf = (k) => (k.startsWith('rs.') ? k : 'rs.o.' + k.toLowerCase());
  const has = (k) => [de, en].every((f) => f.includes('\n' + keyOf(k) + ' =') || f.includes('\n' + k + ' ='));
  const texts = [...Object.values(MENUS).map((m) => m.text), ...KEY_GRID.map((k) => k[2]), ...HOLD_KEYS.map((k) => k[1]), ...Object.values(CHOICES).flat().map((c) => c[1])];
  const used = Object.values(MENUS).map((m) => m.sign);
  for (const menu of Object.keys(MENUS)) for (const device of ['pc', 'phone']) for (const x of entriesOf(menu, { kind: 'rdp', device })) { if (x.text) texts.push(x.text); if (x.sign) used.push(x.sign); }
  for (const k of texts.filter((k) => k.startsWith('rs.') || k.startsWith('term.'))) assert.ok(has(k), 'text ' + k);
  for (const s of used) assert.ok(SIGNS.includes(s), 'sign ' + s);
});

test('the numbers, long and short', () => {
  const o = { t: () => 'Bilder', num: (n, d) => n.toFixed(d).replace('.', ',') };
  assert.equal(linkNumbers({ ms: 18, fps: 60, kbps: 12000 }, o), '18 ms · 60 Bilder · 12 Mbit/s');
  assert.equal(linkNumbers({ ms: 18, fps: 60, kbps: 2400 }, o), '18 ms · 60 Bilder · 2,4 Mbit/s');
  assert.equal(linkNumbers({ ms: 18, fps: 60, kbps: 2400 }, { ...o, short: true }), '18 ms');
  assert.equal(linkNumbers({ ms: null }, { ...o, terminal: true }), '');
  assert.equal(linkNumbers({ ms: 9, fps: 0, kbps: 3 }, o), '9 ms', 'a picture that stands still');
});
