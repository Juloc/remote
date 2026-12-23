import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EdgePeek, followFullScreen, DWELL_MS, HIDE_MS } from '../../../src/Remote/Pages/Sessions/full-picture.js';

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

/** A full screen with a bar at the top (its menu can be open) and a picture; the timers run by hand. */
function screen(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const on = {}, docOn = {}, classes = new Set(), told = [], picture = {}, inBar = {}, menu = { open: false }; let under = picture;
  const listen = (map) => (type, f) => (map[type] ||= []).push(f);
  const bar = (own) => ({ contains: (x) => x === own, querySelector: () => (own && menu.open ? {} : null) });
  const root = { clientHeight: 900, addEventListener: listen(on), classList: { contains: (c) => classes.has(c), toggle: (c, v) => (v ? classes.add(c) : classes.delete(c)) } };
  const doc = { fullscreenElement: root, addEventListener: listen(docOn), elementFromPoint: () => under };
  followFullScreen({ root, frame: { top: bar(inBar), bot: bar(null) }, active: () => true, onTop: (v) => told.push(v), doc });
  const fire = (map, type, e) => { for (const f of map[type] || []) f(e); };
  fire(docOn, 'fullscreenchange');
  return { told, menu, picture, inBar, tick: (ms) => t.mock.timers.tick(ms), move(y, target) { under = target; fire(on, 'pointermove', { clientX: 5, clientY: y, target, buttons: 0, pointerType: 'mouse' }); }, press(target) { under = target; fire(on, 'click', {}); t.mock.timers.tick(0); },
    leave() { doc.fullscreenElement = null; fire(docOn, 'fullscreenchange'); } };
}
test('brushing the top edge says nothing; the bar has the mouse until it is back over the picture', (t) => {
  const s = screen(t);
  s.move(0, s.picture); s.tick(DWELL_MS - 50); s.move(200, s.picture); s.tick(2000);
  assert.deepEqual(s.told, []);
  s.move(0, s.picture); s.tick(DWELL_MS);
  assert.deepEqual(s.told, [true], 'the bar comes in under a mouse that rests at the edge');
  s.move(1, s.inBar); assert.deepEqual(s.told, [true]);
  s.move(60, s.picture);
  assert.deepEqual(s.told, [true, false], 'at once, not only when the bar has gone');
});
test('an open menu of the bar keeps the keys away, also over the picture; its choice gives them back without a move of the mouse', (t) => {
  const s = screen(t);
  s.move(0, s.inBar); s.tick(DWELL_MS); s.menu.open = true; s.move(300, s.picture);
  assert.deepEqual(s.told, [true]);
  s.menu.open = false; s.press(s.picture);
  assert.deepEqual(s.told, [true, false]);
  s.move(0, s.inBar); s.leave();
  assert.deepEqual(s.told, [true, false, true, false], 'the end of full screen too');
});
