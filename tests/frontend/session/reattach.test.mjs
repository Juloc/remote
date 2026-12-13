import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Reattach, delayFor, isDrop, MAX_TRIES } from '../../../src/Remote/Pages/Sessions/reattach.js';

const drop = { keep: true, state: 'closed', info: {}, intentional: false, canAsk: false };

test('the wait grows and stops at 15 s', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 9].map(delayFor), [1500, 3000, 6000, 12000, 15000, 15000, 15000]);
});
test('a close without a code, a busy/timeout/unreachable code and a plain error are drops; the shell ending, a refused login and a host-key dialog are not', () => {
  assert.ok(isDrop('closed', {}) && isDrop('closed', { code: 513 }) && isDrop('closed', { code: 520 }) && isDrop('error', { fatal: false }));
  assert.ok(!isDrop('closed', { code: 1 }) && !isDrop('closed', { code: 769 }) && !isDrop('error', { fatal: true }) && !isDrop('closed', { dialog: true }));
});
test('a few tries with backoff, then null (the Reconnect button)', () => {
  const r = new Reattach();
  const plans = []; for (let i = 0; i < MAX_TRIES; i++) plans.push(r.next(drop));
  assert.deepEqual(plans.map((p) => p.n), [1, 2, 3, 4, 5]);
  assert.deepEqual(plans.map((p) => p.delay), [1500, 3000, 6000, 12000, 15000]);
  assert.equal(r.next(drop), null);
});
test('a good connection starts the count anew', () => {
  const r = new Reattach(2); r.next(drop); r.next(drop); assert.equal(r.next(drop), null);
  r.reset(); assert.equal(r.next(drop).n, 1);
});
test('no reattach without tmux, after a meant end, or when the login is typed on the page', () => {
  const r = new Reattach();
  assert.equal(r.next({ ...drop, keep: false }), null);
  assert.equal(r.next({ ...drop, intentional: true }), null);
  assert.equal(r.next({ ...drop, canAsk: true }), null);
  assert.equal(r.tries, 0);
});
