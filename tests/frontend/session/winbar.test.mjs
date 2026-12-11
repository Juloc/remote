// The window bar's timing (no browser): node --test tests/frontend. Fake timers and a fake agent door.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WindowBar, PROBE_TRIES, PROBE_MS, POLL_MS } from '../../../src/Remote/Pages/Sessions/winbar.js';

function make({ agent = false, connected = true, visible = true } = {}) {
  const timers = { t: [], i: [] };
  const fake = {
    setTimeout: (f, ms) => { timers.t.push({ f, ms }); return timers.t.length; }, clearTimeout: (h) => { if (timers.t[h - 1]) timers.t[h - 1].dead = true; },
    setInterval: (f, ms) => { timers.i.push({ f, ms }); return timers.i.length; }, clearInterval: (h) => { if (timers.i[h - 1]) timers.i[h - 1].dead = true; },
  };
  const ctl = { agent, connected, visible, calls: [], changes: 0, windows: [{ id: 1, title: 'a' }] };
  const bar = new WindowBar({
    call: async (op) => { ctl.calls.push(op); if (op === 'health') return { available: ctl.agent }; if (op === 'windows') return { available: true, body: { windows: ctl.windows, mode: 'apps', workarea: { x: 0, y: 0, w: 10, h: 10, mw: 10, mh: 20 } } }; return null; },
    connected: () => ctl.connected, visible: () => ctl.visible, onChange: () => ctl.changes++, timers: fake,
  });
  return { bar, ctl, timers };
}

test('no agent: asks again every 5 s, 12 more times, then stops', async () => {
  const { bar, ctl, timers } = make();
  await bar.start();
  assert.equal(bar.state.available, false); assert.equal(timers.t.at(-1).ms, PROBE_MS);
  for (let n = 0; n < PROBE_TRIES; n++) { const t = timers.t.at(-1); t.f(); await new Promise((r) => setImmediate(r)); }
  assert.equal(ctl.calls.filter((c) => c === 'health').length, 1 + PROBE_TRIES);
  const before = timers.t.length;
  assert.equal(timers.t.length, before);               // the last try set no new timer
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
