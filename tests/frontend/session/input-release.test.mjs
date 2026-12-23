// Nothing stays pressed on the machine: a letter whose Ctrl went up first, a mouse button let go beside the picture.
import test from 'node:test';
import assert from 'node:assert/strict';
import { StreamClient } from '../../../src/Remote/Pages/Sessions/stream.js';
import { MouseInput } from '../../../src/Remote/Pages/Sessions/mouse.js';

test('a mouse button let go beside the picture is let go on the machine', () => {
  const on = {}, onWin = {}, sent = [];
  const mouse = new MouseInput({ ownerDocument: { defaultView: { addEventListener: (t, f) => { onWin[t] = f; } } }, addEventListener: (t, f) => { on[t] = f; }, getBoundingClientRect: () => ({ left: 0, top: 0 }) });
  mouse.onmousedown = mouse.onmouseup = (s) => sent.push([s.left, s.back]);
  const e = (button) => ({ button, clientX: 1, clientY: 1, preventDefault() {} });
  onWin.mouseup(e(0)); assert.deepEqual(sent, []);
  on.mousedown(e(0)); onWin.mouseup(e(0)); on.mousedown(e(3)); on.mouseup(e(3));
  assert.deepEqual(sent, [[true, false], [false, false], [false, true], [false, false]]);
});

test('Ctrl let go before the letter: the letter is let go on the machine too (it stayed pressed)', () => {
  const sent = [], c = Object.assign(Object.create(StreamClient.prototype), { flushMove() {}, noteInput() {}, send: (b) => sent.push([...b]), mods: { ctrl: false, alt: false, super: false }, held: new Set(), heldKeysyms: new Set(), shortcutKeys: new Map(), layout: 'de', last: {} });
  const r = 'r'.codePointAt(0), ctrl = 0xffe3;
  c.sendKeyEvent(true, ctrl); c.sendKeyEvent(true, r); c.sendKeyEvent(false, ctrl); c.sendKeyEvent(false, r);
  assert.equal(c.held.size, 0);
  assert.deepEqual(sent.at(-1).slice(1), [0x13, 0]);
  sent.length = 0; c.sendKeyEvent(true, r); c.sendKeyEvent(false, r);
  assert.equal(sent.length, 1, 'without Ctrl it is a character as before');
});
