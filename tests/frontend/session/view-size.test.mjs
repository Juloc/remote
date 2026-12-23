// How much of the picture the page asks to see (message 19): window x zoom, and when it is sent. node --test tests/frontend.
import test from 'node:test';
import assert from 'node:assert/strict';
import { keepsItsSize, tookSize, seenPart, viewSize, ViewReport } from '../../../src/Remote/Pages/Sessions/sizegate.js';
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
test('view: the part of the picture in the window, and none when it lies outside', () => {
  const stage = { left: 0, top: 50, right: 400, bottom: 550 };
  assert.deepEqual(seenPart({ left: 0, top: 50, right: 400, bottom: 275 }, stage), { l: 0, t: 0, r: 1, b: 1 });
  assert.deepEqual(seenPart({ left: -400, top: 50, right: 1200, bottom: 1050 }, stage), { l: 0.25, t: 0, r: 0.5, b: 0.5 });
  assert.equal(seenPart({ left: 500, top: 50, right: 900, bottom: 275 }, stage), null);
  assert.equal(seenPart({ left: 0, top: 0, right: 0, bottom: 0 }, stage), null);
});
test('view report: moving the zoomed picture is told, a hair is not', () => {
  const r = rig(), part = { l: 0, t: 0, r: 0.5, b: 0.5 };
  r.set({ w: 900, h: 600, part }); r.report.schedule(); r.pass(300);
  r.set({ w: 900, h: 600, part: { ...part, l: 0.01 } }); r.report.schedule(); r.pass(300);
  assert.equal(r.sent.length, 1);
  r.set({ w: 900, h: 600, part: { l: 0.3, t: 0, r: 0.8, b: 0.5 } }); r.report.schedule(); r.pass(300);
  assert.equal(r.sent.length, 2);
});
test('a machine keeps its size when the picture still differs some seconds after the ask', () => {
  const asked = { w: 936, h: 1680 };
  assert.equal(keepsItsSize({ pic: { w: 600, h: 338 }, asked, since: 6000 }), true);
  assert.equal(keepsItsSize({ pic: { w: 600, h: 338 }, asked, since: 2000 }), false);      // it may still follow
  assert.equal(keepsItsSize({ pic: { w: 936, h: 1680 }, asked, since: 60000 }), false);
  assert.equal(keepsItsSize({ pic: { w: 932, h: 1670 }, asked, since: 60000 }), false);    // rounded by the machine
  assert.equal(keepsItsSize({ pic: { w: 0, h: 0 }, asked, since: 60000 }), false);
  assert.equal(keepsItsSize({ pic: { w: 600, h: 338 }, asked: null, since: 60000 }), false);
});
test('a machine took the size when the picture has it, but for its rounding', () => {
  const asked = { w: 1280, h: 720 };
  assert.equal(tookSize({ w: 1276, h: 712 }, asked), true);
  assert.equal(tookSize({ w: 1280, h: 672 }, asked), false);
  assert.equal(tookSize({ w: 0, h: 0 }, { w: 0, h: 0 }), false);
});
