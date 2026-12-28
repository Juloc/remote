// The phone keyboard switches: mode, auto keyboard, kept values, the display size steps.
import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeInputMode, fieldOf, inputTypeOf, loadInputMode, saveInputMode, loadAutoKb, saveAutoKb, kbValue, setKbValue } from '../../../src/Remote/Pages/Sessions/kb-mode.js';

const store = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) }; };

test('an unknown mode is the field with images, as in JulOS 0.37', () => {
  assert.equal(normalizeInputMode('x'), 'rich'); assert.equal(normalizeInputMode(null), 'rich');
  assert.equal(normalizeInputMode('rich'), 'rich');
});
test('rich uses the field with images; direct is a password field, normal a text field', () => {
  assert.equal(fieldOf('rich'), 'rich'); assert.equal(fieldOf('normal'), 'lines'); assert.equal(fieldOf('direct'), 'secret');
  assert.equal(inputTypeOf('direct'), 'password'); assert.equal(inputTypeOf('normal'), 'text'); assert.equal(inputTypeOf('rich'), 'text');
});
test('the mode and the auto keyboard are kept; auto is on by default', () => {
  const s = store();
  assert.equal(loadInputMode(s), 'rich'); assert.equal(loadAutoKb(s), true);
  saveInputMode(s, 'direct'); saveAutoKb(s, false);
  assert.equal(loadInputMode(s), 'direct'); assert.equal(loadAutoKb(s), false);
  saveAutoKb(s, true); assert.equal(loadAutoKb(s), true);
  assert.equal(loadInputMode({ getItem: () => { throw new Error('x'); } }), 'rich');
});
test('a plain field has a value, a rich one its text', () => {
  const plain = { isContentEditable: false, value: 'a' }, rich = { isContentEditable: true, textContent: 'b' };
  assert.equal(kbValue(plain), 'a'); assert.equal(kbValue(rich), 'b');
  setKbValue(plain, ''); setKbValue(rich, ''); assert.equal(plain.value, ''); assert.equal(rich.textContent, '');
});
