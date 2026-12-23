// The keyboard lock in full screen: this page locks, or the desk around it is asked to (docs/KEYS.md); the hint once.
import test from 'node:test';
import assert from 'node:assert/strict';
import { canLock, createKeyLock, KEYS_MESSAGE } from '../../../src/Remote/Pages/Sessions/kb-lock.js';

const texts = { locked: 'locked', unavailable: 'unavailable' };
const fakeDoc = () => { const handlers = []; return { fullscreenElement: null, addEventListener: (_, h) => handlers.push(h), removeEventListener: () => {}, async full(on) { this.fullscreenElement = on ? {} : null; for (const h of handlers) await h(); } }; };
const fake = (nav, desk) => { const said = [], doc = fakeDoc(); return { doc, said, lock: createKeyLock({ doc, nav, desk, say: (x) => said.push(x), texts }) }; };
const locks = () => { const calls = []; return { calls, nav: { keyboard: { lock: async (...a) => { calls.push('lock' + a.length); }, unlock: () => calls.push('unlock') } } }; };

test('a browser without keyboard.lock: the hint once, nothing locked', async () => {
  assert.equal(canLock({}), false);
  const f = fake({});
  await f.lock.want(true); await f.doc.full(true); await f.doc.full(false); await f.doc.full(true);
  assert.deepEqual(f.said, ['unavailable']);
});
test('full screen locks ALL keys while the session has them; leaving full screen unlocks', async () => {
  const { calls, nav } = locks(), f = fake(nav);
  await f.lock.want(true);
  assert.ok(!calls.includes('lock0'), 'no lock outside full screen');
  await f.doc.full(true);
  assert.equal(calls.at(-1), 'lock0');
  await f.doc.full(false);
  assert.equal(calls.at(-1), 'unlock');
  assert.deepEqual(f.said, ['locked']);
});
test('a way out gives the keys back inside full screen, and taking them locks again', async () => {
  const { calls, nav } = locks(), f = fake(nav);
  await f.lock.want(true); await f.doc.full(true); await f.lock.want(false);
  assert.equal(calls.at(-1), 'unlock');
  await f.lock.want(true);
  assert.equal(calls.at(-1), 'lock0');
});
test('left while the browser still answers: the lock that comes late is taken off again', async () => {
  const calls = []; let go; const nav = { keyboard: { lock: () => new Promise((r) => { go = r; }), unlock: () => calls.push('unlock') } };
  const f = fake(nav);
  await f.lock.want(true); const full = f.doc.full(true); await f.lock.want(false); calls.length = 0; go(); await full;
  assert.deepEqual(calls, ['unlock']); assert.deepEqual(f.said, []);
});
test('a refused lock says unavailable', async () => {
  const f = fake({ keyboard: { lock: async () => { throw new Error('no'); }, unlock: () => {} } });
  await f.lock.want(true); await f.doc.full(true);
  assert.deepEqual(f.said, ['unavailable']);
});
test('framed by the desk: it is told once per change, at its origin only, and this page locks nothing', async () => {
  const sent = [], on = {}, parent = { postMessage: (m, to) => sent.push([m, to]) }, { calls, nav } = locks();
  const f = fake(nav, { win: { parent, addEventListener: (t, h) => { on[t] = h; }, removeEventListener: () => {} }, origin: 'https://os.example.com' });
  await f.lock.want(false); await f.lock.want(true); await f.lock.want(true); await f.doc.full(true); await f.lock.want(false);
  assert.deepEqual(sent, [[{ t: KEYS_MESSAGE, all: true }, 'https://os.example.com'], [{ t: KEYS_MESSAGE, all: false }, 'https://os.example.com']]);
  assert.deepEqual(calls, []);
  const answer = (over) => on.message({ source: parent, origin: 'https://os.example.com', data: { t: KEYS_MESSAGE, locked: true }, ...over });
  answer({ origin: 'https://evil.example.com' }); answer({ source: {} }); answer({ data: { t: KEYS_MESSAGE, locked: 'yes' } }); answer({ data: null });
  assert.deepEqual(f.said, []);
  answer(); answer();
  assert.deepEqual(f.said, ['locked']);
});
test('framed: said again after the load of the page (the desk forgot it), and through the helper of the base when it has one', async () => {
  const sent = [], on = {}, win = { parent: { postMessage: (m) => sent.push(m.all) }, addEventListener: (t, h) => { on[t] = h; }, removeEventListener: () => {} };
  const f = fake(locks().nav, { win, origin: 'https://os.example.com' });
  on.load(); assert.deepEqual(sent, []);
  await f.lock.want(true); on.load(); assert.deepEqual(sent, [true, true]);
  const said = []; win.baseDesk = { keys: (all) => said.push(all) };
  await f.lock.want(false); await f.lock.want(true); on.load();
  assert.deepEqual([sent.length, said], [2, [false, true]], 'the helper says it again by itself');
});
