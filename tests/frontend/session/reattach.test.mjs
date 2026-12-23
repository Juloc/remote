import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Reattach, delayFor, isDrop, onReturn, KEEP_MS } from '../../../src/Remote/Pages/Sessions/reattach.js';

const drop = { keep: true, state: 'closed', info: {}, intentional: false, canAsk: false };

test('the wait grows and stops at 15 s', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 9].map(delayFor), [1500, 3000, 6000, 12000, 15000, 15000, 15000]);
});
test('a close without a code, a busy/timeout/unreachable code and a plain error are drops; the shell ending, a refused login and a host-key dialog are not', () => {
  assert.ok(isDrop('closed', {}) && isDrop('closed', { code: 513 }) && isDrop('closed', { code: 520 }) && isDrop('error', { fatal: false }));
  assert.ok(!isDrop('closed', { code: 1 }) && !isDrop('closed', { code: 769 }) && !isDrop('error', { fatal: true }) && !isDrop('closed', { dialog: true }));
});
test('it is tried for ten minutes with growing pauses, then null (the Reconnect button)', () => {
  let now = 1000;
  const r = new Reattach(KEEP_MS, () => now);
  const delays = [];
  for (let plan = r.next(drop); plan; plan = r.next(drop)) { delays.push(plan.delay); now += plan.delay; }
  assert.deepEqual(delays.slice(0, 5), [1500, 3000, 6000, 12000, 15000]);
  assert.equal(delays.reduce((a, b) => a + b, 0), KEEP_MS);
});
test('a good connection starts the time anew', () => {
  let now = 1000;
  const r = new Reattach(10, () => now); r.next(drop); now += 10; assert.equal(r.next(drop), null);
  r.reset(); assert.equal(r.next(drop).n, 1);
});
test('coming back: a line that is up is probed, a dropped tmux session is tried at once, a try that runs is left alone until it hangs', () => {
  const s = { connected: false, keep: true, everConnected: true, dropped: true, trying: null, intentional: false, canAsk: false };
  assert.equal(onReturn({ ...s, connected: true, keep: false }), 'probe');
  assert.equal(onReturn(s), 'try');
  assert.equal(onReturn({ ...s, trying: 2000 }), null);
  assert.equal(onReturn({ ...s, trying: 11000 }), 'try');
  for (const no of [{ keep: false }, { dropped: false }, { everConnected: false }, { intentional: true }, { canAsk: true }]) assert.equal(onReturn({ ...s, ...no }), null);
});
test('no reattach without tmux, after a meant end, or when the login is typed on the page', () => {
  const r = new Reattach();
  assert.equal(r.next({ ...drop, keep: false }), null);
  assert.equal(r.next({ ...drop, intentional: true }), null);
  assert.equal(r.next({ ...drop, canAsk: true }), null);
  assert.equal(r.tries, 0);
});
