import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PcKeys, MOD_CODES } from '../../../src/Remote/Pages/Sessions/pc-keys.js';
import { KS, charKeysym } from '../../../src/Remote/Pages/Sessions/keys-shortcuts.js';

const make = () => { const out = []; return { out, k: new PcKeys({ named: { Enter: KS.enter, Insert: KS.insert }, send: (d, s) => out.push((d ? '+' : '-') + (Object.entries(MOD_CODES).find(([, v]) => v === s)?.[0] || (s === KS.enter ? 'Enter' : s === KS.insert ? 'Insert' : String.fromCodePoint(s)))) }) }; };
const ev = (key, code, o = {}) => ({ key, code, getModifierState: (m) => m === 'AltGraph' && !!o.altGr, ...o });

test('keys are held on the machine as long as the person holds them', () => {
  const { k, out } = make();
  assert.equal(k.down(ev('Control', 'ControlLeft', { ctrlKey: true })), 'stop');
  assert.equal(k.down(ev('c', 'KeyC', { ctrlKey: true })), 'stop');
  assert.equal(k.up(ev('c', 'KeyC')), true); k.up(ev('Control', 'ControlLeft'));
  assert.deepEqual(out, ['+ControlLeft', '+c', '-c', '-ControlLeft']);
});

test('Ctrl held, V, then S: the paste leaves Ctrl held', () => {
  const { k, out } = make();
  k.down(ev('Control', 'ControlLeft', { ctrlKey: true }));
  assert.equal(k.down(ev('v', 'KeyV', { ctrlKey: true })), 'paste');
  k.pressPaste();
  k.down(ev('s', 'KeyS', { ctrlKey: true }));
  assert.deepEqual(out, ['+ControlLeft', '+v', '-v', '+s']);
});

test('Ctrl let go before the machine answered: the paste brings its own', () => {
  const { k, out } = make();
  k.down(ev('Control', 'ControlLeft', { ctrlKey: true })); k.down(ev('v', 'KeyV', { ctrlKey: true })); k.up(ev('Control', 'ControlLeft'));
  k.pressPaste();
  assert.deepEqual(out.slice(2), ['+ControlLeft', '+v', '-v', '-ControlLeft']);
});

test('the Command key of a Mac is no key for the paste on the machine; Shift+Insert stays itself', () => {
  const { k, out } = make();
  k.down(ev('Meta', 'MetaLeft', { metaKey: true })); assert.equal(k.down(ev('v', 'KeyV', { metaKey: true })), 'paste'); k.pressPaste();
  assert.deepEqual(out, ['+MetaLeft', '-MetaLeft', '+ControlLeft', '+v', '-v', '-ControlLeft']);
  const b = make();
  b.k.down(ev('Shift', 'ShiftLeft', { shiftKey: true })); assert.equal(b.k.down(ev('Insert', 'Insert', { shiftKey: true })), 'paste'); b.k.pressPaste();
  assert.deepEqual(b.out, ['+ShiftLeft', '+Insert', '-Insert']);
});

test('a character of AltGr goes alone, without the Ctrl+Alt Windows holds for it', () => {
  const { k, out } = make();
  k.down(ev('Control', 'ControlLeft', { ctrlKey: true })); k.down(ev('AltGraph', 'AltRight', { altGr: true, ctrlKey: true, altKey: true }));
  assert.equal(k.down(ev('@', 'KeyQ', { altGr: true, ctrlKey: true, altKey: true })), 'stop');
  assert.equal(k.up(ev('@', 'KeyQ')), false); assert.equal(k.up(ev('AltGraph', 'AltRight')), false);
  assert.deepEqual(out, ['+ControlLeft', '+AltRight', '-ControlLeft', '-AltRight', '+@', '-@']);
});

test('a dead key and its letter are left to the field and come as one text', () => {
  const { k, out } = make();
  assert.equal(k.down(ev('Dead', 'BracketLeft')), 'text');
  assert.equal(k.down(ev('e', 'KeyE')), 'text');
  k.typed('é');
  assert.equal(k.down(ev('e', 'KeyE')), 'stop');
  assert.equal(charKeysym('é'), 0xe9);
  assert.deepEqual(out, ['+é', '-é', '+e']);
});

test('a modifier whose release never came (the window manager took it) is let go with the next event', () => {
  const { k, out } = make();
  k.down(ev('Alt', 'AltLeft', { altKey: true })); k.down(ev('Shift', 'ShiftLeft', { altKey: true, shiftKey: true }));
  k.sync({ altKey: false, shiftKey: true });
  assert.deepEqual(out, ['+AltLeft', '+ShiftLeft', '-AltLeft']);
  const g = make();
  g.k.down(ev('AltGraph', 'AltRight', { altGr: true })); g.k.sync(ev('q', 'KeyQ', { altGr: true }));
  assert.deepEqual(g.out, ['+AltRight'], 'AltGr shows no altKey on Linux and is still held');
});
