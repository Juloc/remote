// The layout switch of the session pages (no browser): node --test tests/frontend. A fake media query list that can change.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { followLayout, hasKeys, inPhoneShell } from '../../../src/Remote/Pages/Sessions/layout-follow.js';
import { MEDIA_QUERY } from '../../../src/Remote/Pages/Vault/vault-phone-logic.js';

function fakeQuery(matches) {
  const target = new EventTarget();
  return Object.assign(target, { matches, set(next) { this.matches = next; this.dispatchEvent(new Event('change')); } });
}

test('the test is the vault\'s: 600 px or less, or a coarse pointer', () => {
  assert.equal(MEDIA_QUERY, '(max-width: 600px), (pointer: coarse)');
});

test('the answer at the start is the answer of the query', () => {
  assert.equal(followLayout(fakeQuery(true), () => {}).phone(), true);
  assert.equal(followLayout(fakeQuery(false), () => {}).phone(), false);
});

test('a change calls once with the new answer, and the state follows', () => {
  const mq = fakeQuery(false), seen = [];
  const f = followLayout(mq, (p) => seen.push(p));
  mq.set(true); mq.set(false);
  assert.deepEqual(seen, [true, false]);
  assert.equal(f.phone(), false);
});

test('an event without a real change is no call', () => {
  const mq = fakeQuery(true), seen = [];
  followLayout(mq, (p) => seen.push(p));
  mq.dispatchEvent(new Event('change'));
  assert.deepEqual(seen, []);
});

test('after stop nothing is called', () => {
  const mq = fakeQuery(false), seen = [];
  const f = followLayout(mq, (p) => seen.push(p));
  f.stop(); mq.set(true);
  assert.deepEqual(seen, []);
});

test('an old browser with addListener is followed too', () => {
  let handler = null;
  const mq = { matches: false, addListener: (h) => { handler = h; }, removeListener: () => { handler = null; } };
  const seen = [];
  const f = followLayout(mq, (p) => seen.push(p));
  mq.matches = true; handler();
  assert.deepEqual(seen, [true]);
  f.stop(); assert.equal(handler, null);
});

test('a narrow window of a computer has the bands of a phone and still takes the keys; a phone does not take the focus by itself', () => {
  const win = (coarse) => ({ matchMedia: (q) => ({ matches: q === '(pointer: coarse)' && coarse }) });
  assert.equal(hasKeys(win(false)), true); assert.equal(hasKeys(win(true)), false); assert.equal(hasKeys({}), true);
  assert.equal(inPhoneShell({ name: 'b-phone-shell' }), true); assert.equal(inPhoneShell({ name: '' }), false);
});
