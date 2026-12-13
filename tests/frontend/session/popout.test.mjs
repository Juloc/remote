// A session in its own window: the address, the mark, the size, the watch for the closed window, and the automatic take-back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { popUrl, isOwn, popFeatures, watchWindow } from '../../../src/Remote/Pages/Sessions/popout.js';
import { offerKept } from '../../../src/Remote/Pages/Sessions/kept-take.js';

test('address and mark', () => {
  assert.equal(popUrl('/session/abc?extra=1'), '/session/abc?own=1');
  assert.ok(isOwn('?own=1')); assert.ok(!isOwn('?extra=1') && !isOwn(''));
});
test('the window is 80 % of the screen, between 640 x 480 and 1280 x 800', () => {
  assert.equal(popFeatures({ availWidth: 1000, availHeight: 700 }), 'popup=yes,width=800,height=560');
  assert.equal(popFeatures({ availWidth: 3840, availHeight: 2160 }), 'popup=yes,width=1280,height=800');
  assert.equal(popFeatures({ availWidth: 500, availHeight: 400 }), 'popup=yes,width=640,height=480');
});
test('the watch calls once when the window is closed, and can be stopped', () => {
  let tick = null, cleared = 0, closed = 0;
  const timers = { set: (f) => { tick = f; return 7; }, clear: () => { cleared++; } };
  const win = { closed: false };
  watchWindow({ win, onClosed: () => closed++, timers });
  tick(); assert.equal(closed, 0);
  win.closed = true; tick(); assert.equal(closed, 1); assert.equal(cleared, 1);
  const stop = watchWindow({ win: { closed: false }, onClosed: () => closed++, timers }); stop(); assert.equal(cleared, 2);
});
test('auto: the kept session is taken without a question', async () => {
  const calls = []; let asked = 0;
  const d = { connId: 'c', auto: true, failedText: 'x', say: () => {}, open: (t) => calls.push(t), ask: async () => { asked++; return 'new'; },
    door: async (m, p) => (m === 'GET' ? { ok: true, data: { sessions: [{ id: 'h', name: 'n', since: '2026-12-13T10:00:00Z', unwatchedSince: '2026-12-13T10:01:00Z', device: 'd', own: true }] } } : { ok: true, data: { ticket: 'T' } }) };
  assert.equal(await offerKept(d), 'taken');
  assert.equal(asked, 0); assert.deepEqual(calls, ['T']);
});
