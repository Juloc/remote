// The walk through the step-up of a terminal upload (no browser): node --test tests/frontend
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { proveStepUp, CONFIRM_URL, PURPOSE, NEEDED, OFF } from '../../../src/Remote/Pages/Sessions/term-stepup.js';

const ok = { ok: true, status: 200, data: {} };
const needed = { ok: false, status: 403, data: { error: NEEDED } };

function make(answers, { ask = true, done = true } = {}) {
  const log = { calls: 0, asked: 0, opened: [], waited: 0, said: [] };
  const o = {
    call: async () => { log.calls++; return answers.shift() ?? needed; },
    ask: async () => { log.asked++; return typeof ask === 'function' ? ask(log.asked) : ask; },
    open: (url) => log.opened.push(url),
    done: async () => { log.waited++; return done; },
    say: (k) => log.said.push(k),
  };
  return { o, log };
}

test('the confirm page of the base is the address, for this purpose, and the person comes back to the connections', () => {
  assert.equal(PURPOSE, 'terminal.upload');
  const u = new URL(CONFIRM_URL, 'https://example.com');
  assert.equal(u.pathname, '/confirm');
  assert.equal(u.searchParams.get('purpose'), 'terminal.upload');
  assert.equal(u.searchParams.get('next'), '/connections');
});

test('a confirmation that stands goes straight on: nothing is asked, no page opens', async () => {
  const { o, log } = make([ok]);
  assert.equal(await proveStepUp(o), 'ok');
  assert.deepEqual([log.calls, log.asked, log.opened.length], [1, 0, 0]);
});

test('without a confirmation the person is asked, the confirm page opens in a new tab, and the next call decides', async () => {
  const { o, log } = make([needed, ok]);
  assert.equal(await proveStepUp(o), 'ok');
  assert.deepEqual(log.opened, [CONFIRM_URL]);
  assert.deepEqual([log.calls, log.asked, log.waited], [2, 1, 1]);
});

test('a person who does not want to confirm, or does not come back, uploads nothing', async () => {
  const a = make([needed], { ask: false });
  assert.equal(await proveStepUp(a.o), 'cancelled');
  assert.deepEqual(a.log.opened, []);
  const b = make([needed], { done: false });
  assert.equal(await proveStepUp(b.o), 'cancelled');
  assert.equal(b.log.calls, 1);
});

test('a server that keeps asking is not asked for ever: three rounds, then it says it failed', async () => {
  const { o, log } = make([needed, needed, needed, needed, needed]);
  assert.equal(await proveStepUp(o), 'failed');
  assert.equal(log.calls, 3);
  assert.deepEqual(log.said, ['failed']);
});

test('the switch of the administrator being off is told as off, with no confirmation asked for nothing', async () => {
  const { o, log } = make([{ ok: false, status: 403, data: { error: OFF } }]);
  assert.equal(await proveStepUp(o), 'off');
  assert.deepEqual([log.asked, log.opened.length], [0, 0]);
});

test('any other answer of the server (no session, an error) fails and says so', async () => {
  const { o, log } = make([{ ok: false, status: 500, data: { error: 'server.error' } }]);
  assert.equal(await proveStepUp(o), 'failed');
  assert.deepEqual(log.said, ['failed']);
  const b = make([{ ok: false, status: 0, data: {} }]);
  assert.equal(await proveStepUp(b.o), 'failed');
});
