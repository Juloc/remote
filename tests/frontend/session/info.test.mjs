// The info of the session bands (no browser): node --test tests/frontend
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadPercents, barLevel, isStale, connLevel, connText } from '../../../src/Remote/Pages/Sessions/info.js';
import { stepK, clampK, K_MIN, K_MAX } from '../../../src/Remote/Pages/Sessions/sizegate.js';

test('load percentages from a sysinfo body: whole numbers, capped, wrong values dropped', () => {
  assert.deepEqual(loadPercents({ cpu: 23.4, ram: 61, disk: 81 }), { cpu: 23, ram: 61, disk: 81 });
  assert.deepEqual(loadPercents({ cpu: 250, ram: -3, disk: 'x' }), { cpu: 100, ram: 0, disk: null });
  assert.deepEqual(loadPercents({ hostname: 'x' }), { cpu: null, ram: null, disk: null });
  assert.deepEqual(loadPercents(null), { cpu: null, ram: null, disk: null });
});
test('bar levels: ok below 75, warn from 75, danger from 90', () => {
  assert.deepEqual([0, 74, 75, 89, 90, 100].map(barLevel), ['ok', 'ok', 'warn', 'warn', 'danger', 'danger']);
});
test('a reading older than 10 s is stale', () => {
  assert.equal(isStale(20_000, 10_001), false); assert.equal(isStale(20_001, 10_000), true); assert.equal(isStale(5, 0), true);
});
test('the dot: bad when not connected or reconnecting, warn when slow or recently reconnected', () => {
  const now = 1_000_000;
  assert.equal(connLevel({ connected: false, now }), 'bad');
  assert.equal(connLevel({ connected: true, reconnecting: true, now }), 'bad');
  assert.equal(connLevel({ connected: true, ms: 301, now }), 'warn');
  assert.equal(connLevel({ connected: true, ms: 300, now }), 'ok');
  assert.equal(connLevel({ connected: true, ms: 20, reconnectedAt: now - 60_000, now }), 'warn');
  assert.equal(connLevel({ connected: true, ms: 20, reconnectedAt: now - 301_000, now }), 'ok');
});
test('the connection text', () => {
  assert.equal(connText({ fps: 59.6, ms: 35.2, kbps: 16800 }, (n) => n.toFixed(1)), '60 fps · 35 ms · 2.1 MB/s');
  assert.equal(connText({ fps: 60, ms: null, kbps: 0 }, (n) => n.toFixed(1), { phone: true }), '– ms · 60 fps');
});
test('zoom step: out is k x 1.12, in is k / 1.12, both clamped', () => {
  assert.ok(Math.abs(stepK(1, 'out') - 1.12) < 1e-9);
  assert.ok(Math.abs(stepK(1, 'in') - 1 / 1.12) < 1e-9);
  assert.equal(stepK(K_MAX, 'out'), K_MAX); assert.equal(stepK(K_MIN, 'in'), K_MIN);
  assert.equal(clampK(NaN), 1);
});
