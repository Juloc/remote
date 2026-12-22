// How much of the picture the page asks to see (message 19): window x zoom, and when it is sent. node --test tests/frontend.
import test from 'node:test';
import assert from 'node:assert/strict';
import { viewSize, ViewReport } from '../../../src/Remote/Pages/Sessions/sizegate.js';
import { vmSize } from '../../../src/Remote/Pages/Sessions/taskbar-geom.js';

const stage = { w: 390, h: 700 };

test('view: without zoom it is what is asked of the machine', () => {
  assert.deepEqual(viewSize({ stage, dpr: 3, k: 0.8 }), { w: 936, h: 1680 });
});
test('view: a zoom wants more of the picture, a zoom under 1 nothing less, and the message has two bytes a side', () => {
  assert.deepEqual(viewSize({ stage, dpr: 3, k: 0.8, zoom: 2.5 }), { w: 2340, h: 4200 });
  assert.deepEqual(viewSize({ stage, dpr: 3, k: 0.8, zoom: 0.5 }), { w: 936, h: 1680 });
  assert.equal(viewSize({ stage, dpr: 3, k: 1, zoom: 1000 }).w, 65535);
});
test('view: a fixed resolution is not asked for, so the screen pixels count, without k', () => {
  assert.deepEqual(viewSize({ stage, dpr: 2, k: 0.5, pinned: true }), { w: 780, h: 1400 });
});
test('view: the cut-out strip of the machine is part of the picture', () => {
  assert.deepEqual(viewSize({ stage: { w: 1000, h: 500 }, vm: (s) => vmSize(s, { side: 'bottom', p: 40 }) }), { w: 1000, h: 540 });
});

function rig() {
  let now = 0, timer = null, want = { w: 900, h: 600 };
  const sent = [];
  const report = new ViewReport(() => want, (v) => sent.push(v), { now: () => now, set: (f, ms) => (timer = { f, at: now + ms }), clear: () => { timer = null; } });
  return { report, sent, set: (v) => { want = v; }, pass: (ms) => { now += ms; if (timer && timer.at <= now) { const f = timer.f; timer = null; f(); } } };
}

test('view report: one message for many changes, none for the same size again', () => {
  const r = rig();
  r.report.schedule(); r.pass(100); r.report.schedule(); r.pass(299);
  assert.equal(r.sent.length, 0);
  r.pass(1);
  assert.deepEqual(r.sent, [{ w: 900, h: 600 }]);
  r.set({ w: 904, h: 610 }); r.report.schedule(); r.pass(300);
  assert.equal(r.sent.length, 1);
  r.set({ w: 1800, h: 1200 }); r.report.schedule(); r.pass(300);
  assert.equal(r.sent.length, 2);
});
test('view report: the longer wait after connecting is not cut short, and a new connection hears it again', () => {
  const r = rig();
  r.report.schedule(1500); r.pass(100); r.report.schedule(); r.pass(400);
  assert.equal(r.sent.length, 0);
  r.pass(1000);
  assert.equal(r.sent.length, 1);
  r.report.reset(); r.report.schedule(); r.pass(300);
  assert.equal(r.sent.length, 2);
});
test('view report: nothing while there is nothing to say', () => {
  const r = rig();
  r.set(null); r.report.schedule(); r.pass(300);
  assert.equal(r.sent.length, 0);
});
