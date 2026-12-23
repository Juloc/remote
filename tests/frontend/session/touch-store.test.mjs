// Two-finger zoom is on from the start (the owner, 22 Dec), also on a device that stored the old default; who switches it off keeps it off. node --test tests/frontend.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadTouch, saveTouch } from '../../../src/Remote/Pages/Sessions/touch-session.js';
import { TouchGestures } from '../../../src/Remote/Pages/Sessions/touch-gestures.js';

const store = (v) => { let s = v === undefined ? null : JSON.stringify(v); return { getItem: () => s, setItem: (_, x) => { s = x; } }; };

test('the zoom with two fingers: the default, the old store, and a choice of the person', () => {
  assert.equal(loadTouch(store()).pinch, 'view');
  assert.equal(loadTouch(store({ mode: 'pad', pinch: 'off', holdMs: 700 })).pinch, 'view');
  assert.equal(loadTouch(store({ mode: 'pad', pinch: 'off', holdMs: 700 })).holdMs, 700);
  const s = store();
  saveTouch({ ...loadTouch(s), pinch: 'off' }, s);
  assert.equal(loadTouch(s).pinch, 'off');
});

test('a phone starts as a touchpad, once also when it kept the old default; a mode the person chose stays', () => {
  assert.equal(loadTouch(store(), true).mode, 'pad');
  assert.equal(loadTouch(store(), false).mode, 'tablet');
  assert.equal(loadTouch(store({ mode: 'tablet', z: 1, holdMs: 700 }), true).mode, 'pad');
  assert.equal(loadTouch(store({ mode: 'tablet', z: 1, holdMs: 700 }), true).holdMs, 700);
  assert.equal(loadTouch(store({ mode: 'direct', z: 1 }), true).mode, 'direct');
  const s = store();
  saveTouch({ ...loadTouch(s, true), mode: 'tablet' }, s);
  assert.equal(loadTouch(s, true).mode, 'tablet');
});

test('two fingers zoom the picture as a touchpad too', () => {
  const g = new TouchGestures(loadTouch(store(), true)), acts = [];
  const at = (id, x, y, t) => ({ id, x, y, t });
  acts.push(...g.down(at(1, 100, 300, 0)), ...g.down(at(2, 140, 300, 10)));
  for (let i = 1; i <= 8; i++) acts.push(...g.move(at(1, 100 - 10 * i, 300, 10 + 16 * i)), ...g.move(at(2, 140 + 10 * i, 300, 12 + 16 * i)));
  acts.push(...g.up(at(1, 20, 300, 200)), ...g.up(at(2, 220, 300, 204)));
  assert.ok(acts.some((a) => a.type === 'zoom' && a.ratio > 3)); assert.ok(acts.some((a) => a.type === 'zoomEnd'));
  assert.ok(!acts.some((a) => a.type === 'pinch' || a.type === 'pinchEnd'));
});
