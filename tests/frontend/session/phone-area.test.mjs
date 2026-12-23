import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KeyboardWatch, viewportContent } from '../../../src/Remote/Pages/Sessions/phone-area.js';
import { panDrag } from '../../../src/Remote/Pages/Sessions/kbpan.js';

test('a keyboard is more than the address bar, and turning the phone starts again', () => {
  const k = new KeyboardWatch();
  assert.equal(k.measure(390, 780), false);
  assert.equal(k.measure(390, 724), false);
  assert.equal(k.measure(390, 460), true); assert.equal(k.open, true);
  assert.equal(k.measure(390, 780), true); assert.equal(k.open, false);
  assert.equal(k.measure(780, 390), false); assert.equal(k.open, false);
});
test('the viewport asks once for a page that gets smaller', () => {
  const c = viewportContent('width=device-width, initial-scale=1');
  assert.match(c, /^width=device-width, initial-scale=1, interactive-widget=resizes-content$/);
  assert.equal(viewportContent(c), c);
});
test('fingers move the picture first, the rest scrolls the machine', () => {
  assert.deepEqual(panDrag(0, 100, -60), { offset: 60, rest: 0 });
  assert.deepEqual(panDrag(80, 100, -60), { offset: 100, rest: -40 });
  assert.deepEqual(panDrag(0, 0, 30), { offset: 0, rest: 30 });
});
