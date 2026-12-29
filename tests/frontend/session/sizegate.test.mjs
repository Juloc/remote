// The size logic of the session (no browser): node --test tests/frontend. The gate cases are those of the JulOS 0.37 test (layoutlog.test.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { LastArea, Pull, PULL_MS, SizeWait, realArea, SizeGate, SETTLE_MS, sameArea, waitsForFirstFrame, clampK, defaultK, loadK, saveK, remoteSize, ticketRequest } from '../../../src/Remote/Pages/Sessions/sizegate.js';

const last = { w: 1100, h: 2000 };

test('gate: small swings are ignored', () => {
  const g = new SizeGate();
  assert.equal(g.decide(0, { w: 1104, h: 2010 }, last).action, 'skip');
  assert.equal(g.decide(0, { w: 1112, h: 2000 }, last).action, 'send');
  assert.equal(g.decide(0, { w: 1100, h: 2020 }, last).action, 'send');
});
test('gate: while the keyboard moves it waits, then sends', () => {
  const g = new SizeGate(); const want = { w: 1100, h: 1200 };
  const d = g.decide(1000, want, last, { holdUntil: 1600 });
  assert.equal(d.action, 'wait'); assert.equal(d.why, 'hold'); assert.ok(d.delay >= 600);
  assert.equal(g.decide(1700, want, last, { holdUntil: 1600 }).action, 'send');
});
test('gate: at most one change a second', () => {
  const g = new SizeGate(); g.sent(10000);
  const d = g.decide(10400, { w: 900, h: 1500 }, last);
  assert.equal(d.why, 'gap'); assert.ok(d.delay >= 600 && d.delay < 700);
  assert.equal(g.decide(11100, { w: 900, h: 1500 }, last).action, 'send');
});
test('gate: the brake after 6 changes in 20 s, free again later', () => {
  const g = new SizeGate();
  for (let i = 0; i < 6; i++) g.sent(i * 1500);
  const d = g.decide(9000, { w: 800, h: 1400 }, last);
  assert.equal(d.why, 'storm'); assert.equal(d.delay, 4000);
  assert.equal(g.decide(30000, { w: 800, h: 1400 }, last).action, 'send');
});
test('gate: settling (the wanted size must stay the same) and force', () => {
  const g = new SizeGate({ settleMs: 250 });
  assert.equal(g.decide(0, { w: 900, h: 1500 }, last).why, 'settle');
  assert.equal(g.decide(100, { w: 700, h: 1500 }, last).why, 'settle');       // changed again: starts over
  assert.equal(g.decide(400, { w: 700, h: 1500 }, last).action, 'send');
  g.sent(400);
  assert.equal(g.decide(410, last, last, { force: true, holdUntil: 99999 }).action, 'send');
});
test('gate: a size that jumps every 100 ms gives only a few sends', () => {
  const g = new SizeGate(); let sent = 0, lastSent = { ...last }, t = 0;
  for (let i = 0; i < 200; i++) {
    t += 100; const want = { w: 900 + (i % 2) * 300, h: 1500 };
    if (g.decide(t, want, lastSent).action === 'send') { g.sent(t); lastSent = want; sent++; }
  }
  assert.ok(sent <= 8, 'sent: ' + sent);
});
test('first frame: nothing is sent in the first 6 s before the first frame', () => {
  assert.equal(waitsForFirstFrame(5000, 0, false), true);
  assert.equal(waitsForFirstFrame(6000, 0, false), false);
  assert.equal(waitsForFirstFrame(100, 0, true), false);
});

test('k: clamp 0.35 to 1.8, garbage becomes 1', () => {
  assert.equal(clampK(0.1), 0.35); assert.equal(clampK(9), 1.8); assert.equal(clampK(0.8), 0.8); assert.equal(clampK(NaN), 1);
});
test('k: default 1 on a computer, 0.8 on a phone', () => {
  assert.equal(defaultK({ fine: true, wide: true }), 1);
  assert.equal(defaultK({ fine: false, wide: true }), 0.8);
  assert.equal(defaultK({ fine: true, wide: false }), 0.8);
});
const mem = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, v) }; };
test('k: kept per connection, clamped on the way in and out, default when none', () => {
  const s = mem();
  assert.equal(loadK(s, 'a', 0.8), 0.8);
  saveK(s, 'a', 1.2); saveK(s, 'b', 5);
  assert.equal(loadK(s, 'a', 0.8), 1.2); assert.equal(loadK(s, 'b', 0.8), 1.8); assert.equal(loadK(s, 'c', 1), 1);
  s.setItem('rs.k.d', 'junk'); assert.equal(loadK(s, 'd', 0.8), 0.8);
  s.setItem('rs.k.e', '0.01'); assert.equal(loadK(s, 'e', 1), 0.35);
});
test('remote size: stage x dpr x k, multiples of 4 and 2, floor 400 x 300', () => {
  assert.deepEqual(remoteSize({ stage: { w: 1437, h: 801 }, dpr: 1, k: 1 }), { w: 1436, h: 800 });
  assert.deepEqual(remoteSize({ stage: { w: 400, h: 800 }, dpr: 3, k: 0.8 }), { w: 960, h: 1920 });
  assert.deepEqual(remoteSize({ stage: { w: 100, h: 100 }, dpr: 1, k: 1 }), { w: 400, h: 400 });
});

import { zoomPercent, kForPercent, pinchK, ZOOM_PERCENTS, loadQuality, saveQuality } from '../../../src/Remote/Pages/Sessions/sizegate.js';
test('zoom: percent is 100 / k, the presets 75 to 200 % are inside the k range', () => {
  assert.equal(zoomPercent(1), 100); assert.equal(zoomPercent(0.8), 125); assert.equal(zoomPercent(0.5), 200);
  for (const p of ZOOM_PERCENTS) { const k = kForPercent(p); assert.ok(k >= 0.35 && k <= 1.8); assert.equal(zoomPercent(k), p); }
});
test('zoom: a pinch spread makes k smaller, clamped; a nonsense ratio changes nothing', () => {
  assert.equal(pinchK(1, 2), 0.5); assert.equal(pinchK(1, 10), 0.35); assert.equal(pinchK(1, 0.1), 1.8); assert.equal(pinchK(0.8, 0), 0.8);
});
test('quality: kept per connection, unknown becomes auto', () => {
  const s = mem(); const norm = (v) => (['auto', '60', '30'].includes(v) ? v : 'auto');
  assert.equal(loadQuality(s, 'a', norm), 'auto');
  saveQuality(s, 'a', '30'); saveQuality(s, 'b', 'bogus');
  assert.equal(loadQuality(s, 'a', norm), '30'); assert.equal(loadQuality(s, 'b', norm), 'auto'); assert.equal(loadQuality(s, 'c', norm), 'auto');
});

test('ticket: carries the level this device chose for the connection', () => {
  const store = new Map([['rs.q.c1', 'fast']]);
  const quality = loadQuality({ getItem: (k) => store.get(k) ?? null }, 'c1', (id) => (id === 'fast' ? id : 'auto'));
  const body = ticketRequest({ connection: 'c1', sid: 's', login: { password: '', username: 'anna' }, size: { w: 1280, h: 800 }, acceptCert: null, quality });
  assert.deepEqual(JSON.parse(JSON.stringify(body)), { connection: 'c1', sid: 's', username: 'anna', width: 1280, height: 800, quality: 'fast' });
});

test('a window that is moved asks for nothing, one that is pulled only after it stood still', () => {
  const area = { w: 1200, h: 700, k: 1, cut: '' };
  assert.equal(sameArea(area, { ...area }), true);
  assert.equal(sameArea(area, { ...area, w: 1201 }), true);          // a pixel of rounding on another monitor
  assert.equal(sameArea(area, { ...area, w: 1240 }), false);
  assert.equal(sameArea(area, { ...area, k: 0.8 }), false);
  assert.equal(sameArea(area, null), false);
  const gate = new SizeGate({ settleMs: SETTLE_MS }), last = { w: 1200, h: 700 };
  let sent = 0;
  for (let t = 0; t <= 1000; t += 50) { const want = { w: 1200 + t / 5, h: 700 }; gate.observe(t, want); if (gate.decide(t, want, last).action === 'send') sent++; }
  assert.equal(sent, 0);          // still being pulled
  assert.equal(gate.decide(1000 + SETTLE_MS - 60, { w: 1400, h: 700 }, last).action, 'wait');
  assert.equal(gate.decide(1000 + SETTLE_MS, { w: 1400, h: 700 }, last).action, 'send');
});

test('a very small window asks for a picture of its own shape, so nothing of it is cut off', () => {
  for (const stage of [{ w: 600, h: 200 }, { w: 220, h: 500 }, { w: 300, h: 200 }]) {
    const r = remoteSize({ stage });
    assert.ok(r.w >= 400 && r.h >= 300 && Math.abs(r.w / r.h - stage.w / stage.h) < 0.02, JSON.stringify(r));
  }
  assert.deepEqual(remoteSize({ stage: { w: 1200, h: 700 } }), { w: 1200, h: 700 });
  assert.deepEqual(remoteSize({ stage: { w: 0, h: 0 } }), { w: 400, h: 300 });
});

test('area: a minimised window (0 x 0) or one just opening keeps the last real size, coming back is no change', () => {
  const a = new LastArea(), full = { w: 1200, h: 700 };
  assert.deepEqual(a.of(full), full); assert.equal(a.gone, false);
  for (const none of [{ w: 0, h: 0 }, { w: 1200, h: 0 }, { w: 40, h: 30 }]) { assert.deepEqual(a.of(none), full); assert.equal(a.gone, true); }
  assert.deepEqual(a.of({ w: 1200, h: 700 }), full); assert.equal(a.gone, false);
  assert.equal(sameArea({ ...a.of({ w: 0, h: 0 }), k: 1, cut: '' }, { ...full, k: 1, cut: '' }), true);
});
test('area: the sizes a window passes through while it is being minimised are not kept: behind, the session goes on with the size it had (the owner, 29 Dec)', () => {
  const a = new LastArea(), full = { w: 2560, h: 1320 };
  a.of(full, 1000);
  for (let i = 1; i <= 11; i++) a.of({ w: 2560 - i * 130, h: 1320 - i * 60 }, 60000 + i * 16);          // the desk lets a full window shrink to its small form, then hides it
  assert.deepEqual(a.of({ w: 0, h: 0 }, 60190), full); assert.equal(a.gone, true);
  assert.deepEqual(a.of({ w: 0, h: 0 }, 90000), full);
  for (let i = 11; i >= 1; i--) a.of({ w: 2560 - i * 130, h: 1320 - i * 60 }, 95000 - i * 16);          // and back
  assert.deepEqual(a.of(full, 95000), full); assert.equal(a.gone, false);
  assert.deepEqual(a.of({ w: 0, h: 0 }, 95100), full);          // minimised again at once
});
test('area: a size the window really stood at is kept when it is minimised', () => {
  const a = new LastArea(), small = { w: 900, h: 600 };
  a.of({ w: 2560, h: 1320 }, 1000); a.of(small, 5000);
  assert.deepEqual(a.of({ w: 0, h: 0 }, 9000), small);
  const b = new LastArea(); b.of(small, 1000);
  assert.deepEqual(b.of({ w: 0, h: 0 }, 1050), small);          // minimised right after it opened: its own size, not a usual one
});
test('area: a window that begins minimised asks for a usual size, not for the smallest', () => {
  const s = remoteSize({ stage: new LastArea().of({ w: 0, h: 0 }) }); assert.ok(s.w >= 1024 && s.h >= 700);
  assert.equal(realArea({ w: 390, h: 500 }), true);
});
test('pull: a jump waits a moment, a pull until it is let go', () => {
  const p = new Pull();
  for (let t = 1000; t <= 1240; t += 20) assert.equal(p.changed(t), SETTLE_MS);          // the animation of a snap
  assert.equal(p.letGo(), false);
  let wait = 0; for (let t = 5000; t <= 6000; t += 50) wait = p.changed(t);
  assert.equal(wait, PULL_MS); assert.equal(p.letGo(), true); assert.equal(p.letGo(), false);
});
test('wait for the new picture: quiet at first, then a word, then a failure; a machine that keeps its size says nothing', () => {
  const run = () => { const due = [], said = []; const w = new SizeWait((s) => said.push(s), { set: (f, ms) => due.push({ f, ms }) - 1, clear: (i) => { if (due[i]) due[i].f = () => {}; } }); return { w, due, said }; };
  const a = run(); a.w.asked(true); a.w.end(); for (const d of a.due) d.f(); assert.deepEqual(a.said, []);
  const b = run(); b.w.asked(true); b.due[0].f(); b.w.end(); b.due[1].f(); assert.deepEqual(b.said, ['wait', null]);
  const c = run(); c.w.asked(true); for (const d of c.due) d.f(); assert.deepEqual(c.said, ['wait', 'failed']);
  const d = run(); d.w.asked(false); assert.equal(d.due.length, 0);
});
