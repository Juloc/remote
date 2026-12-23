// The poll of the machine's load: every 5 s, 30 s rest after an error or when nothing is known, nothing in the background, nothing after stop.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SysPoll } from '../../../src/Remote/Pages/Sessions/sysinfo.js';

function rig(answers, state = { connected: true, visible: true }) {
  const timers = { q: [], setTimeout(f, ms) { const h = { f, ms }; this.q.push(h); return h; }, clearTimeout(h) { this.q = this.q.filter((x) => x !== h); } };
  const got = []; let calls = 0;
  const p = new SysPoll({ call: async () => { calls++; const a = answers.shift(); if (a instanceof Error) throw a; return a; }, connected: () => state.connected, visible: () => state.visible, onData: (d) => got.push(d), timers });
  const fire = async () => { const h = timers.q.shift(); await h.f(); await new Promise((r) => setImmediate(r)); return h.ms; };
  return { p, got, calls: () => calls, timers, fire, state };
}
const ok = (cpu) => ({ available: true, cpu });

test('asks at once, then every 5 s', async () => {
  const r = rig([ok(10), ok(20)]); r.p.start();
  assert.equal(await r.fire(), 0); assert.equal(r.got[0].cpu, 10);
  assert.equal(await r.fire(), 5000); assert.equal(r.got[1].cpu, 20); assert.equal(r.calls(), 2);
});
test('an error rests 30 s and keeps what is shown; nothing known takes it away', async () => {
  const r = rig([null, new Error('x'), ok(1), { available: false }]); r.p.start();
  await r.fire(); assert.equal(r.timers.q[0].ms, 30000);
  await r.fire(); assert.equal(r.timers.q[0].ms, 30000); assert.deepEqual(r.got, []);
  await r.fire(); assert.equal(r.timers.q[0].ms, 5000);
  await r.fire(); assert.equal(r.timers.q[0].ms, 30000); assert.equal(r.got.at(-1), null);
});
test('nothing is asked while hidden or not connected; stop ends it and clears the load', async () => {
  const r = rig([ok(1)]); r.state.visible = false; r.p.start();
  await r.fire(); assert.equal(r.calls(), 0); assert.equal(r.timers.q[0].ms, 5000);
  r.p.stop(); assert.equal(r.timers.q.length, 0); assert.equal(r.got.at(-1), null);
});
