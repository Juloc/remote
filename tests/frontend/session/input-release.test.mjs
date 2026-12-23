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

test('a sign made with Shift here is typed without Shift there, and Shift is held again; letters go as they are', () => {
  const sent = [], c = Object.assign(Object.create(StreamClient.prototype), { flushMove() {}, noteInput() {}, send: (b) => sent.push([...b]), mods: { ctrl: false, alt: false, super: false }, held: new Set(), heldKeysyms: new Set(), shortcutKeys: new Map(), layout: 'de', last: {} });
  const shift = 0xffe1, at = (ch) => ch.codePointAt(0), up = [5, 0x2a, 0], down = [5, 0x2a, 2];
  for (const ch of ['|', '@', '{', '#']) {
    sent.length = 0; c.sendKeyEvent(true, shift); c.sendKeyEvent(true, at(ch)); c.sendKeyEvent(false, at(ch)); c.sendKeyEvent(false, shift);
    assert.deepEqual(sent, [down, up, [6, 0, at(ch)], down, up], ch);
  }
  sent.length = 0; c.sendKeyEvent(true, shift); c.sendKeyEvent(true, at('A')); c.sendKeyEvent(false, shift);
  assert.deepEqual(sent, [down, [6, 0, 65], up]);
  sent.length = 0; c.sendKeyEvent(true, shift); c.sendKeyEvent(true, at('Ü'));          // its own key with its own Shift; the one of the person is held again afterwards
  assert.deepEqual(sent, [down, up, down, [5, 0x1a, 2], [5, 0x1a, 0], up, down]); assert.ok(c.held.has(0x2a << 1));
  c.sendKeyEvent(false, shift); sent.length = 0; c.sendKeyEvent(true, at('|')); assert.deepEqual(sent, [[6, 0, 124]]);
});

test('a sign the US layout of xrdp has no key for is named to the page; nothing is said for Windows or another layout', () => {
  const make = (o) => { const said = []; const c = Object.assign(Object.create(StreamClient.prototype), { flushMove() {}, noteInput() {}, send() {}, mods: {}, held: new Set(), heldKeysyms: new Set(), shortcutKeys: new Map(), layout: 'qwerty', last: {}, usLayout: true, typesOnKeys: true, onunknownsign: (x) => said.push(x), ...o }); for (const ch of '€a|²') { c.sendKeyEvent(true, ch.codePointAt(0)); c.sendKeyEvent(false, ch.codePointAt(0)); } return said; };
  assert.deepEqual(make({}), ['€', '²']); assert.deepEqual(make({ typesOnKeys: false }), []); assert.deepEqual(make({ usLayout: false }), []);
});
