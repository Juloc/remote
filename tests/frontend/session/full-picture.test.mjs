import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EdgePeek, DWELL_MS, HIDE_MS } from '../../../src/Remote/Pages/Sessions/full-picture.js';

test('a bar comes in after a rest at its edge and goes when the mouse has left it', () => {
  const p = new EdgePeek(), height = 900;
  assert.deepEqual(p.step({ y: 400, height }), { cancel: true });
  assert.deepEqual(p.step({ y: 0, height }), { bar: 'top', after: DWELL_MS });
  assert.equal(p.step({ y: 1, height }), null);
  assert.deepEqual(p.step({ y: 50, height }), { cancel: true });          // only passed by
  p.step({ y: 0, height }); p.set('top');
  assert.deepEqual(p.step({ y: 20, height, onBar: true }), { cancel: true });
  assert.deepEqual(p.step({ y: 300, height, busy: true }), { cancel: true });          // a menu of it is open
  assert.deepEqual(p.step({ y: 300, height }), { bar: '', after: HIDE_MS });
  p.set('');
  assert.equal(p.step({ y: 899, height }).bar, 'bottom');
});
test('dragging something to the edge of the machine does not bring the bar', () => {
  assert.deepEqual(new EdgePeek().step({ y: 0, height: 900, pressed: true }), { cancel: true });
});
