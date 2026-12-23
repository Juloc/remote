// The info of the session bands (no browser): node --test tests/frontend
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadOf, barLevel, isStale, connLevel, connText } from '../../../src/Remote/Pages/Sessions/info.js';
import { stepK, clampK, K_MIN, K_MAX } from '../../../src/Remote/Pages/Sessions/sizegate.js';

test('the load from the answer: wrong values dropped, nothing known is null', () => {
  const gb = 1024 ** 3;
  assert.deepEqual(loadOf({ available: true, cpu: 23.4, cores: 4, ram: { used: 1, total: 4, percent: 25 }, disks: [{ name: '/', used: gb, total: 2 * gb, percent: 50 }, { name: '/x', used: 1, total: 0, percent: 1 }, 'x'] }),
    { cpu: 23, cores: 4, cpuMean: false, ram: { name: '', used: 1, total: 4, percent: 25 }, disks: [{ name: '/', used: gb, total: 2 * gb, percent: 50 }] });
  assert.equal(loadOf({ available: true, cpu: 'x' }), null); assert.equal(loadOf({ available: false, cpu: 5 }), null); assert.equal(loadOf(null), null);
});
test('bar levels: ok below 75, warn from 75, danger from 90', () => {
  assert.deepEqual([0, 74, 75, 89, 90, 100].map(barLevel), ['ok', 'ok', 'warn', 'warn', 'danger', 'danger']);
});
test('a reading older than three asks is stale', () => {
  assert.equal(isStale(26_000, 10_000), false); assert.equal(isStale(26_001, 10_000), true); assert.equal(isStale(5, 0), true);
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
