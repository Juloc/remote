// The text-pointer detection of the session (no browser): node --test tests/frontend
import test from 'node:test';
import assert from 'node:assert/strict';
import { cursorInfo, watchForTextField } from '../../../src/Remote/Pages/Sessions/cursor-info.js';

// a canvas of w x h whose pixels are opaque inside the given box
const canvas = (w, h, box) => ({ width: w, height: h, getContext: () => ({ getImageData: () => {
  const d = new Uint8ClampedArray(w * h * 4);
  for (let y = box.y; y < box.y + box.h; y++) for (let x = box.x; x < box.x + box.w; x++) d[(y * w + x) * 4 + 3] = 255;
  return { data: d };
} }) });

test('cursor: a narrow tall pointer with the hot spot in the middle is the I-beam, margin ignored', () => {
  const c = cursorInfo(canvas(32, 32, { x: 14, y: 6, w: 5, h: 20 }), 16, 16);
  assert.equal(c.ibeam, true); assert.equal(c.bw, 5); assert.equal(c.bh, 20);
});
test('cursor: an arrow (hot spot at the corner) and a wide shape are not', () => {
  assert.equal(cursorInfo(canvas(32, 32, { x: 0, y: 0, w: 12, h: 19 }), 0, 0).ibeam, false);
  assert.equal(cursorInfo(canvas(32, 32, { x: 4, y: 12, w: 24, h: 8 }), 16, 16).ibeam, false);
});
test('cursor: pixels that cannot be read count the whole image', () => {
  const c = cursorInfo({ width: 8, height: 20, getContext: () => { throw new Error('tainted'); } }, 4, 10);
  assert.equal(c.bw, 8); assert.equal(c.bh, 20);
});
test('watch: opens when the I-beam arrives within the window, not after', () => {
  let t = 0, ibeam = false, opened = 0; const queue = [];
  const later = (f, ms) => queue.push({ f, at: t + ms });
  watchForTextField({ isIbeam: () => ibeam, active: () => true, open: () => opened++, now: () => t, later });
  const run = (until) => { while (queue.length && queue[0].at <= until) { const q = queue.shift(); t = q.at; q.f(); } };
  run(600); assert.equal(opened, 0);
  ibeam = true; run(900); assert.equal(opened, 1);
  // late: never opens after 1.6 s
  t = 0; opened = 0; ibeam = false; queue.length = 0;
  watchForTextField({ isIbeam: () => ibeam, active: () => true, open: () => opened++, now: () => t, later });
  run(1800); ibeam = true; run(4000); assert.equal(opened, 0);
});
test('watch: stops when cancelled or when the keyboard is already open', () => {
  let opened = 0, active = true; const queue = [];
  const stop = watchForTextField({ isIbeam: () => true, active: () => active, open: () => opened++, now: () => 0, later: (f) => queue.push(f) });
  stop(); queue.shift()(); assert.equal(opened, 0);
  const q2 = []; watchForTextField({ isIbeam: () => true, active: () => false, open: () => opened++, now: () => 0, later: (f) => q2.push(f) });
  q2.shift()(); assert.equal(opened, 0);
});
