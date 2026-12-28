// The pointer of the touchpad: where it stands after a move and after the picture was fitted again.
import test from 'node:test';
import assert from 'node:assert/strict';
import { padStep, keptPoint, panRest } from '../../../src/Remote/Pages/Sessions/touch-pointer.js';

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
test('a zoomed picture moves under two fingers first, at its edge they scroll the machine', () => {
  assert.deepEqual(panRest({ x: 0, y: -40 }, { x: 0, y: -10 }, 0, 30), { dx: 0, dy: 0 });
  assert.deepEqual(panRest({ x: 0, y: 0 }, { x: 0, y: 0 }, 0, 30), { dx: 0, dy: 30 });
  assert.deepEqual(panRest({ x: -5, y: 0 }, { x: -2, y: 0 }, 3, 30), { dx: 0, dy: 30 });
});
