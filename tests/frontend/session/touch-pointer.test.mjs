// The pointer of the touchpad: where it stands after a move and after the picture was fitted again.
import test from 'node:test';
import assert from 'node:assert/strict';
import { padStep, keptPoint, panRest, rescaled } from '../../../src/Remote/Pages/Sessions/touch-pointer.js';

test('the pointer starts in the middle and stays inside the picture', () => {
  assert.deepEqual(padStep(null, 0, 0, 1, 600, 400), { x: 300, y: 200 });
  assert.deepEqual(padStep({ x: 10, y: 10 }, -50, 5, 0.5, 600, 400), { x: 0, y: 20 });
});
test('a picture fitted again (the keyboard opened or closed) leaves the pointer where it is seen, so the next tap clicks there', () => {
  assert.deepEqual(keptPoint({ x: 12, y: 380 }, 600, 400), { x: 12, y: 380 });
  assert.deepEqual(keptPoint({ x: 12, y: 380 }, 600, 200), { x: 12, y: 199 });
  assert.deepEqual(keptPoint({ x: 12, y: 380 }, 0, 0), { x: 12, y: 380 });
  assert.equal(keptPoint(null, 600, 400), null);
});
test('a picture sent larger or smaller keeps the pointer on the same place of the desktop; another desktop keeps the pixel', () => {
  assert.deepEqual(rescaled({ x: 536, y: 301 }, { w: 1072, h: 602 }, { w: 2560, h: 1440 }), { x: 1280, y: 720 });
  assert.deepEqual(rescaled({ x: 100, y: 800 }, { w: 896, h: 1610 }, { w: 896, h: 900 }), { x: 100, y: 800 });
  assert.deepEqual(rescaled({ x: 5, y: 6 }, null, { w: 10, h: 10 }), { x: 5, y: 6 });
  assert.deepEqual(rescaled({ x: 5, y: 6 }, { w: 0, h: 0 }, { w: 10, h: 10 }), { x: 5, y: 6 });
  assert.equal(rescaled(null, { w: 1, h: 1 }, { w: 2, h: 2 }), null);
});
test('a zoomed picture moves under two fingers first, at its edge they scroll the machine', () => {
  assert.deepEqual(panRest({ x: 0, y: -40 }, { x: 0, y: -10 }, 0, 30), { dx: 0, dy: 0 });
  assert.deepEqual(panRest({ x: 0, y: 0 }, { x: 0, y: 0 }, 0, 30), { dx: 0, dy: 30 });
  assert.deepEqual(panRest({ x: -5, y: 0 }, { x: -2, y: 0 }, 3, 30), { dx: 0, dy: 30 });
});
test('after the picture changed its size the next press says its own place, and a move of the old size is not sent', async () => {
  const { StreamClient } = await import('../../../src/Remote/Pages/Sessions/stream.js');
  const size = { w: 1072, h: 602 }, c = Object.assign(Object.create(StreamClient.prototype), { connected: true, link: { touchRx() {} }, perf: { received() {} }, last: { x: 10, y: 20 }, moves: { pending: { x: 11, y: 21 }, take() { this.pending = null; } },
    display: { getWidth: () => size.w, getHeight: () => size.h, resize(w, h) { size.w = w; size.h = h; } } });
  const say = (w, h) => { const v = new DataView(new ArrayBuffer(5)); v.setUint8(0, 3); v.setUint16(1, w); v.setUint16(3, h); c.receive(v.buffer); };
  say(1072, 602); assert.deepEqual(c.last, { x: 10, y: 20 });
  say(2560, 1440); assert.deepEqual([c.last.x, c.last.y, c.moves.pending], [-1, -1, null]);
});
