// The WebGL renderer of the terminal: an area the browser measured differently from the pixel ratio draws beside itself (a black terminal). node --test tests/frontend.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { glMismatch } from '../../../src/Remote/Pages/Sessions/terminal.js';

test('a drawing area that does not fit the pixel ratio is noticed, rounding is not', () => {
  assert.equal(glMismatch(345, 345, 2), true, 'half the size: the case of 22 Dec');
  assert.equal(glMismatch(690, 345, 2), false);
  assert.equal(glMismatch(1034, 345, 3), false, 'one pixel of rounding');
  assert.equal(glMismatch(949, 345, 2.75), false);
  assert.equal(glMismatch(0, 0, 2), false, 'not laid out yet');
});
