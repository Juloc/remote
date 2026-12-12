// The poll of the machine's load: every 3 s, 30 s rest after an error, nothing in the background, nothing after stop.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SysPoll } from '../../../src/Remote/Pages/Sessions/sysinfo.js';

function rig(answers, state = { connected: true, visible: true }) {
  const timers = { q: [], setTimeout(f, ms) { const h = { f, ms }; this.q.push(h); return h; }, clearTimeout(h) { this.q = this.q.filter((x) => x !== h); } };
  const got = []; const calls = [];
  const p = new SysPoll({ call: async (op) => { calls.push(op); const a = answers.shift(); if (a instanceof Error) throw a; return a; }, connected: () => state.connected, visible: () => state.visible, onData: (d) => got.push(d), timers });
  const fire = async () => { const h = timers.q.shift(); await h.f(); await new Promise((r) => setImmediate(r)); return h.ms; };
  return { p, got, calls, timers, fire, state };
}
const ok = (cpu) => ({ available: true, body: { cpu, ram: 5, disk: 6 } });

test('asks at once, then every 3 s', async () => {
  const r = rig([ok(10), ok(20)]); r.p.start();
  assert.equal(await r.fire(), 0); assert.deepEqual(r.got[0], { cpu: 10, ram: 5, disk: 6 });
  assert.equal(await r.fire(), 3000); assert.equal(r.got[1].cpu, 20);
  assert.deepEqual(r.calls, ['sysinfo', 'sysinfo']);
});
test('an error or a missing answer rests 30 s', async () => {
  const r = rig([null, new Error('x'), ok(1)]); r.p.start();
  await r.fire(); assert.equal(r.timers.q[0].ms, 30000);
  await r.fire(); assert.equal(r.timers.q[0].ms, 30000);
  await r.fire(); assert.equal(r.timers.q[0].ms, 3000);
});
test('nothing is asked while hidden or not connected; stop ends it and clears the bars', async () => {
  const r = rig([ok(1)]); r.state.visible = false; r.p.start();
  await r.fire(); assert.deepEqual(r.calls, []); assert.equal(r.timers.q[0].ms, 3000);
  r.p.stop(); assert.equal(r.timers.q.length, 0); assert.equal(r.got.at(-1), null);
});
