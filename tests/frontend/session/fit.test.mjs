// Where the picture lies and how the mouse maps back (no browser): node --test tests/frontend
import test from 'node:test';
import assert from 'node:assert/strict';
import { keepShape, fitPicture, toRemote, viewTransform } from '../../../src/Remote/Pages/Sessions/fit.js';

test('fit: the width of the stage decides the scale', () => {
  const f = fitPicture({ stage: { w: 960, h: 600 }, pic: { w: 1280, h: 800 }, dpr: 1 });
  assert.equal(f.scale, 0.75); assert.equal(f.x, 0); assert.equal(f.y, 0);
});
test('fit: a picture that fits 1:1 on the screen stays exactly there (scale x dpr near 1)', () => {
  assert.equal(fitPicture({ stage: { w: 1436, h: 800 }, pic: { w: 1440, h: 800 }, dpr: 1 }).scale, 1);
  assert.equal(fitPicture({ stage: { w: 1000, h: 700 }, pic: { w: 1996, h: 1400 }, dpr: 2 }).scale, 0.5);
});
test('fit: a fixed resolution is fitted whole with margins, centred', () => {
  const f = fitPicture({ stage: { w: 1000, h: 500 }, pic: { w: 800, h: 600 }, dpr: 1, fixed: true });
  assert.ok(Math.abs(f.scale - 500 / 600) < 1e-9);
  assert.ok(Math.abs(f.x - (1000 - 800 * f.scale) / 2) < 1e-6); assert.equal(f.y, 0);
});
test('fit: a fixed resolution that is 1:1 keeps its margins', () => {
  const f = fitPicture({ stage: { w: 1920, h: 1100 }, pic: { w: 1280, h: 720 }, dpr: 1, fixed: true });
  assert.ok(f.scale > 1);           // the stage is larger: scaled up to fit whole
  const g = fitPicture({ stage: { w: 1282, h: 722 }, pic: { w: 1280, h: 720 }, dpr: 1, fixed: true });
  assert.equal(g.scale, 1); assert.equal(g.x, 1); assert.equal(g.y, 1);
});
test('fit: empty sizes give the neutral fit', () => {
  assert.deepEqual(fitPicture({ stage: { w: 0, h: 0 }, pic: { w: 100, h: 100 } }), { scale: 1, x: 0, y: 0 });
});

const rect = (left, top, width, height) => ({ left, top, width, height });
test('mouse: the box of the picture (margins, scale, zoom) is the whole mapping', () => {
  // picture 1000x500 shown at 0.5 x zoom 2 = 1:1 box of 1000x500 at (40, 30)
  assert.deepEqual(toRemote(540, 280, rect(40, 30, 1000, 500), { w: 1000, h: 500 }), { x: 500, y: 250 });
  // scaled down: box 500x250 at (100, 100)
  assert.deepEqual(toRemote(350, 225, rect(100, 100, 500, 250), { w: 1000, h: 500 }), { x: 500, y: 250 });
});
test('mouse: a point in a margin counts as the edge of the picture', () => {
  const r = rect(100, 50, 800, 600);
  assert.deepEqual(toRemote(10, 10, r, { w: 800, h: 600 }), { x: 0, y: 0 });
  assert.deepEqual(toRemote(2000, 2000, r, { w: 800, h: 600 }), { x: 799, y: 599 });
});
test('mouse: no box yet maps to the origin', () => {
  assert.deepEqual(toRemote(5, 5, rect(0, 0, 0, 0), { w: 10, h: 10 }), { x: 0, y: 0 });
});
test('view: margins, pan and zoom make the wrapper transform; nothing makes none', () => {
  assert.equal(viewTransform({ x: 0, y: 0 }, { z: 1, x: 0, y: 0 }), '');
  assert.equal(viewTransform({ x: 10, y: 0 }, { z: 1, x: 0, y: 0 }), 'translate(10px, 0px)');
  assert.equal(viewTransform({ x: 10, y: 5 }, { z: 2, x: -4, y: 1 }), 'translate(6px, 6px) scale(2)');
});

test('the old picture keeps its shape in a canvas of another size', () => {
  assert.deepEqual(keepShape({ w: 1600, h: 900 }, { w: 800, h: 900 }), { x: 0, y: 225, w: 800, h: 450 });
  assert.deepEqual(keepShape({ w: 1600, h: 900 }, { w: 1600, h: 900 }), { x: 0, y: 0, w: 1600, h: 900 });
  const p = keepShape({ w: 1200, h: 800 }, { w: 1900, h: 700 }); assert.ok(Math.abs(p.w / p.h - 1.5) < 0.01);
});
