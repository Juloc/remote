import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTermKeyboard, KEYS } from '../../../src/Remote/Pages/Sessions/term-kb.js';
import { fieldBytes } from '../../../src/Remote/Pages/Sessions/terminal.js';
import { freeSlot } from '../../../src/Remote/Pages/Sessions/term-layout.js';

function setup({ ready = true, changed = false } = {}) {
  const on = {}, sent = [];
  const field = { value: '', type: '', addEventListener: (name, fn) => { on[name] = fn; } };
  const kb = createTermKeyboard(field, {
    ready: () => ready, shortcut: () => true,
    typed: (back, add) => { sent.push([back, add]); return changed; },
    key: (sym) => sent.push(['key', sym]), char: (ch, mods) => sent.push(['char', ch, !!mods.ctrl]),
  });
  const fire = (name, e = {}) => on[name]({ preventDefault() {}, stopPropagation() {}, ...e });
  const write = (value, composing = false) => { field.value = value; fire('input', { isComposing: composing }); };
  return { kb, field, fire, write, sent };
}

test('a swiped word, a correction and a dictated sentence arrive once, as backspaces and text', () => {
  const s = setup();
  s.write('Grus '); s.write('Grüße '); s.write('Grüße an alle');
  assert.deepEqual(s.sent, [[0, 'Grus '], [3, 'üße '], [0, 'an alle']]);
});
test('a composed word is not sent twice when something else reached the shell meanwhile', () => {
  const s = setup();
  s.fire('compositionstart'); s.write('ls', true); s.kb.forget();
  assert.equal(s.field.value, 'ls');
  s.fire('compositionend');
  assert.deepEqual(s.sent, [[0, 'ls']]);
  assert.equal(s.field.value, '');
});
test('Enter, a backspace in the empty field and Ctrl+C go as keys; a backspace with text comes by the change', () => {
  const s = setup();
  s.write('ab');
  s.fire('keydown', { key: 'Backspace' });
  s.fire('keydown', { key: 'Enter' });
  assert.equal(s.field.value, '');
  s.fire('beforeinput', { inputType: 'deleteContentBackward' });
  s.fire('keydown', { key: 'c', ctrlKey: true });
  s.fire('beforeinput', { inputType: 'insertLineBreak' });
  assert.deepEqual(s.sent.slice(1), [['key', KEYS.Enter], ['key', KEYS.Backspace], ['char', 'c', true], ['key', KEYS.Enter]]);
});
test('what went in changed by a modifier is not corrected later; without a connection nothing is kept', () => {
  const s = setup({ changed: true });
  s.write('c');
  assert.equal(s.field.value, '');
  const off = setup({ ready: false });
  off.write('x');
  assert.deepEqual([off.sent, off.field.value], [[], '']);
});
test('a password question turns the field into a password field and back', () => {
  const s = setup();
  s.kb.secret(true); assert.equal(s.field.type, 'password');
  s.kb.secret(false); assert.equal(s.field.type, 'text');
});
test('a modifier of the key rows takes the first character, the backspaces go first', () => {
  assert.equal(fieldBytes(2, 'cd', { ctrl: true }), '\x7f\x7f\x03d');
  assert.equal(fieldBytes(0, 'ab', {}), 'ab');
});
test('the number of a closed tab is free again', () => {
  assert.equal(freeSlot([0, 2, 3]), 1);
  assert.equal(freeSlot([]), 0);
});
