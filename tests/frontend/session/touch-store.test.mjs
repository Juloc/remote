// Two-finger zoom is on from the start (the owner, 22 Dec), also on a device that stored the old default; who switches it off keeps it off. node --test tests/frontend.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadTouch, saveTouch } from '../../../src/Remote/Pages/Sessions/touch-session.js';

const store = (v) => { let s = v === undefined ? null : JSON.stringify(v); return { getItem: () => s, setItem: (_, x) => { s = x; } }; };

test('the zoom with two fingers: the default, the old store, and a choice of the person', () => {
  assert.equal(loadTouch(store()).pinch, 'view');
  assert.equal(loadTouch(store({ mode: 'pad', pinch: 'off', holdMs: 700 })).pinch, 'view');
  assert.equal(loadTouch(store({ mode: 'pad', pinch: 'off', holdMs: 700 })).holdMs, 700);
  const s = store();
  saveTouch({ ...loadTouch(s), pinch: 'off' }, s);
  assert.equal(loadTouch(s).pinch, 'off');
});
