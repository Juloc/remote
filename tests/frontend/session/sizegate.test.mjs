// The size logic of the session (no browser): node --test tests/frontend. The gate cases are those of the JulOS 0.37 test (layoutlog.test.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { SizeGate, waitsForFirstFrame, clampK, defaultK, loadK, saveK, remoteSize } from '../../../src/Remote/Pages/Sessions/sizegate.js';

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
  assert.deepEqual(remoteSize({ stage: { w: 100, h: 100 }, dpr: 1, k: 1 }), { w: 400, h: 300 });
});
