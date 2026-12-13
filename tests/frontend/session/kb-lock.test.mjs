// The keyboard lock in full screen: the key list, the lock and unlock calls, and the hint once.
import test from 'node:test';
import assert from 'node:assert/strict';
import { LOCKED_KEYS, canLock, watchKeyLock } from '../../../src/Remote/Pages/Sessions/kb-lock.js';

const texts = { locked: 'locked', unavailable: 'unavailable' };
const fake = (nav) => {
  const said = [], handlers = [];
  const doc = { fullscreenElement: null, addEventListener: (_, h) => handlers.push(h), removeEventListener: () => {} };
  watchKeyLock({ doc, nav, say: (x) => said.push(x), texts });
  return { doc, said, change: async (full) => { doc.fullscreenElement = full ? {} : null; for (const h of handlers) await h(); } };
};

test('the list holds the system keys of 0.37', () => {
  for (const k of ['Escape', 'AltLeft', 'MetaLeft', 'KeyW', 'KeyT', 'KeyN', 'F4', 'F5']) assert.ok(LOCKED_KEYS.includes(k), k);
});
test('a browser without keyboard.lock: the hint once, nothing locked', async () => {
  assert.equal(canLock({}), false);
  const f = fake({});
  await f.change(true); await f.change(false); await f.change(true);
  assert.deepEqual(f.said, ['unavailable']);
});
test('full screen locks the list, says so once, and leaving unlocks', async () => {
  const calls = [];
  const f = fake({ keyboard: { lock: async (k) => { calls.push(['lock', k]); }, unlock: () => calls.push(['unlock']) } });
  await f.change(true); await f.change(false); await f.change(true);
  assert.deepEqual(calls.map((c) => c[0]), ['lock', 'unlock', 'lock']);
  assert.deepEqual(calls[0][1], LOCKED_KEYS);
  assert.deepEqual(f.said, ['locked']);
});
test('a refused lock says unavailable', async () => {
  const f = fake({ keyboard: { lock: async () => { throw new Error('no'); }, unlock: () => {} } });
  await f.change(true);
  assert.deepEqual(f.said, ['unavailable']);
});
