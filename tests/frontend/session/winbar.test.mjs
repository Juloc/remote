// The window bar's timing (no browser): node --test tests/frontend. Fake timers and a fake agent door.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WindowBar, PROBE_TRIES, PROBE_MS, PROBE_SLOW_MS, POLL_MS } from '../../../src/Remote/Pages/Sessions/winbar.js';

function make({ agent = false, connected = true, visible = true } = {}) {
  const timers = { t: [], i: [] };
  const fake = {
    setTimeout: (f, ms) => { timers.t.push({ f, ms }); return timers.t.length; }, clearTimeout: (h) => { if (timers.t[h - 1]) timers.t[h - 1].dead = true; },
    setInterval: (f, ms) => { timers.i.push({ f, ms }); return timers.i.length; }, clearInterval: (h) => { if (timers.i[h - 1]) timers.i[h - 1].dead = true; },
  };
  const ctl = { agent, connected, visible, calls: [], changes: 0, windows: [{ id: 1, title: 'a' }] };
  const bar = new WindowBar({
    call: async (op) => { ctl.calls.push(op); if (op === 'health') return { available: ctl.agent }; if (op === 'windows' && 'windowsReply' in ctl && ctl.windowsReply !== undefined) return ctl.windowsReply;
      if (op === 'apps' && ctl.appsReply !== undefined) return ctl.appsReply;
      if (op === 'windows') return { available: true, body: { windows: ctl.windows, mode: 'apps', workarea: { x: 0, y: 0, w: 10, h: 10, mw: 10, mh: 20 } } }; return null; },
    connected: () => ctl.connected, visible: () => ctl.visible, onChange: () => ctl.changes++, timers: fake,
  });
  return { bar, ctl, timers };
}

test('no agent: asks again every 5 s, 12 more times, then every 30 s', async () => {
  const { bar, ctl, timers } = make();
  await bar.start();
  assert.equal(bar.state.available, false); assert.equal(timers.t.at(-1).ms, PROBE_MS);
  for (let n = 0; n < PROBE_TRIES; n++) { const t = timers.t.at(-1); t.f(); await new Promise((r) => setImmediate(r)); }
  assert.equal(ctl.calls.filter((c) => c === 'health').length, 1 + PROBE_TRIES);
  assert.equal(timers.t.at(-1).ms, PROBE_SLOW_MS);      // after the last fast try: a slow timer, not the end
  assert.equal(ctl.calls.includes('windows'), false);
});
test('an agent that comes up later is found by a later try', async () => {
  const { bar, ctl, timers } = make();
  await bar.start();
  ctl.agent = true; timers.t.at(-1).f(); await new Promise((r) => setImmediate(r));
  assert.equal(bar.state.available, true); assert.equal(timers.i.at(-1).ms, POLL_MS);
  assert.deepEqual(bar.state.windows.map((w) => w.id), [1]); assert.equal(bar.state.mode, 'apps'); assert.ok(bar.state.workarea);
});
test('polling pauses when the page is hidden or the session is not connected, and keeps only numeric ids', async () => {
  const { bar, ctl } = make({ agent: true });
  await bar.start();
  ctl.calls.length = 0; ctl.visible = false; await bar.poll(); assert.deepEqual(ctl.calls, []);
  ctl.visible = true; ctl.connected = false; await bar.poll(); assert.deepEqual(ctl.calls, []);
  ctl.connected = true; ctl.windows = [{ id: 2 }, { id: '3' }, { id: -1 }, { id: 1.5 }, null, { id: 7 }]; await bar.poll();
  assert.deepEqual(bar.state.windows.map((w) => w.id), [2, 7]);
});
test('stop cancels the timers and an answer that comes late changes nothing', async () => {
  const { bar, ctl, timers } = make({ agent: true });
  await bar.start();
  const late = bar.poll(); const n = ctl.changes;       // an answer is on its way ...
  bar.stop(); assert.ok(timers.i[0].dead);
  await late; assert.equal(ctl.changes, n); assert.deepEqual(bar.state.windows, []);
});
test('1: an agent that goes offline clears the bar, stops the poll and starts the probe again', async () => {
  const { bar, ctl, timers } = make({ agent: true });
  await bar.start();
  assert.equal(bar.state.windows.length, 1);
  const n = ctl.changes; ctl.calls.length = 0;
  ctl.windowsReply = { available: false }; ctl.agent = false;
  await bar.poll(); await new Promise((r) => setImmediate(r));
  assert.deepEqual(bar.state.windows, []); assert.equal(bar.state.available, false); assert.ok(ctl.changes > n);
  assert.ok(timers.i.at(-1).dead);                       // the 2 s poll is stopped
  assert.ok(ctl.calls.includes('health'));               // and the probe is asked again
  ctl.windowsReply = undefined; ctl.agent = true; timers.t.at(-1).f(); await new Promise((r) => setImmediate(r));
  assert.equal(bar.state.available, true);               // it comes back when the agent returns
  ctl.windowsReply = null; ctl.agent = false; await bar.poll(); await new Promise((r) => setImmediate(r));
  assert.equal(bar.state.available, false);              // a null reply does the same
});
test('2: the app list is cached only after a good reply; a failed call is asked again', async () => {
  const { bar, ctl } = make({ agent: true });
  ctl.appsReply = null;
  assert.deepEqual(await bar.loadApps(), []); assert.equal(bar.state.apps, null);
  ctl.appsReply = { available: true, body: { apps: [{ id: 'a', name: 'A' }, { id: 5, name: 'bad' }] } };
  assert.deepEqual((await bar.loadApps()).map((a) => a.id), ['a']);
  ctl.calls.length = 0; await bar.loadApps(); assert.deepEqual(ctl.calls, []);          // cached now
});
test('4: one poll at a time; an older reply never overwrites a newer one; an extra poll runs after it', async () => {
  const pending = []; let calls = 0; const seen = [];
  const bar = new WindowBar({
    call: (op) => { if (op === 'health') return Promise.resolve({ available: true }); calls++; return new Promise((res) => pending.push(res)); },
    connected: () => true, visible: () => true, onChange: (st) => seen.push(st.windows.map((w) => w.id).join()),
    timers: { setTimeout: () => 1, clearTimeout() {}, setInterval: () => 1, clearInterval() {} },
  });
  const reply = (id) => ({ available: true, body: { windows: [{ id }] } });
  await bar.start();                                     // the first poll is on its way
  assert.equal(calls, 1);
  bar.poll(); bar.poll();                                // the action poll and the timer: no second call yet
  assert.equal(calls, 1);
  pending[0](reply(1)); await new Promise((r) => setImmediate(r));
  assert.equal(calls, 2);                                // exactly one more round, not two
  pending[1](reply(2)); await new Promise((r) => setImmediate(r));
  assert.deepEqual(seen.slice(1), ['1', '2']); assert.equal(calls, 2);
  assert.deepEqual(bar.state.windows.map((w) => w.id), [2]);
});
test('5: the probe waits while the page is hidden, goes on slowly after the last try and ends only with stop', async () => {
  const { bar, ctl, timers } = make();
  await bar.start();
  for (let n = 0; n < PROBE_TRIES; n++) { timers.t.at(-1).f(); await new Promise((r) => setImmediate(r)); }
  assert.equal(timers.t.at(-1).ms, PROBE_SLOW_MS);
  ctl.visible = false; ctl.calls.length = 0;
  const hiddenTimer = timers.t.at(-1); hiddenTimer.f(); await new Promise((r) => setImmediate(r));
  assert.deepEqual(ctl.calls, []);                       // hidden: nothing asked
  assert.equal(timers.t.at(-1).ms, PROBE_SLOW_MS); assert.notEqual(timers.t.at(-1), hiddenTimer);   // but it looks again later
  ctl.visible = true; ctl.agent = true; timers.t.at(-1).f(); await new Promise((r) => setImmediate(r));
  assert.deepEqual(ctl.calls.slice(0, 1), ['health']); assert.equal(bar.state.available, true);
  bar.stop(); ctl.agent = false; ctl.visible = true;
  await bar.start(); const last = timers.t.at(-1); bar.stop(); assert.ok(last.dead);
});
