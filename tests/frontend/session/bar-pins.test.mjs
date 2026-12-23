// The pinned programs against a made-up server (no browser): node --test tests/frontend.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createBarPins } from '../../../src/Remote/Pages/Sessions/bar-pins.js';

function server(programs = []) {
  const s = { programs, sent: [], fail: false, down: false };
  s.request = async (method, path, body) => {
    if (s.down) return { ok: false, data: {} };
    if (method === 'GET') return { ok: true, data: { programs: s.programs } };
    s.sent.push(body);
    if (s.fail) return { ok: false, data: {} };
    s.programs = body.programs;
    return { ok: true, data: {} };
  };
  return s;
}
const make = (s) => createBarPins({ request: s.request, connection: 'c1', onChange: () => {} });

test('pin, move and unpin send the whole list of the connection', async () => {
  const s = server(['a']), pins = make(s);
  assert.equal(await pins.toggle('b'), true);
  assert.equal(await pins.move('b', 0), true);
  assert.equal(await pins.toggle('a'), true);
  assert.deepEqual(s.sent, [{ connection: 'c1', programs: ['a', 'b'] }, { connection: 'c1', programs: ['b', 'a'] }, { connection: 'c1', programs: ['b'] }]);
  assert.deepEqual(pins.ids, ['b']);
});

test('a refused change is taken back', async () => {
  const s = server(['a']), pins = make(s);
  await pins.load();
  s.fail = true;
  assert.equal(await pins.toggle('b'), false);
  assert.deepEqual(pins.ids, ['a']);
});

test('nothing is written while the list was not read, so a failed read never loses pins', async () => {
  const s = server(['a']), pins = make(s);
  s.down = true;
  assert.equal(await pins.toggle('b'), false);
  assert.equal(s.sent.length, 0);
  s.down = false;
  await pins.toggle('b');
  assert.deepEqual(s.programs, ['a', 'b']);
});
