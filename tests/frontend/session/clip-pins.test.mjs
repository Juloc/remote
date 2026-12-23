// Pinned texts in the browser (no browser, a made-up server): node --test tests/frontend.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPins } from '../../../src/Remote/Pages/Sessions/clip-pins.js';

function server(items = []) {
  const s = { items: [...items], fail: null, calls: [], n: 0 };
  s.request = async (method, path, body) => {
    s.calls.push(method + ' ' + path);
    if (s.fail) return { ok: false, status: s.fail.status, data: { code: s.fail.code } };
    if (method === 'GET') return { ok: true, status: 200, data: { items: s.items } };
    return { ok: true, status: 200, data: path.endsWith('/pins') ? { id: 'n' + ++s.n, text: body.text } : {} };
  };
  return s;
}
const texts = (p) => p.list().map((x) => x.text);

test('loads once, adds and removes at once, and puts it right when the server says no', async () => {
  const s = server([{ id: 'a', text: 'one' }, { id: 'b' }]), p = createPins({ request: s.request });
  await Promise.all([p.load(), p.load()]);
  assert.equal(s.calls.length, 1); assert.deepEqual(texts(p), ['one', null]);

  const adding = p.add(' two ');
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(texts(p), ['one', null, 'two']);
  assert.deepEqual(await adding, { ok: true, id: 'n1' });
  assert.ok(!p.list()[2].pending);

  s.fail = { status: 409, code: 'pins.full' };
  assert.deepEqual(await p.add('three'), { ok: false, code: 'pins.full' });
  assert.deepEqual(await p.remove('a'), { ok: false, code: 'pins.full' });
  assert.deepEqual(await p.reorder(['n1', 'b', 'a']), { ok: false, code: 'pins.full' });
  assert.deepEqual(texts(p), ['one', null, 'two']);

  s.fail = null;
  assert.deepEqual(await p.reorder(['n1', 'b', 'a']), { ok: true });
  assert.deepEqual(await p.remove('b'), { ok: true });
  assert.deepEqual(texts(p), ['two', 'one']);
  assert.equal((await p.add('x'.repeat(8 * 1024 + 1))).code, 'too_long');
  assert.equal((await p.add('  ')).code, 'invalid');
});

test('a failed load is asked again, a 401 is told, a pin removed elsewhere stays removed', async () => {
  const s = server([{ id: 'a', text: 'one' }]);
  let out = 0;
  const p = createPins({ request: s.request, onSignedOut: () => out++ });
  s.fail = { status: 401 };
  assert.deepEqual(await p.load(), { ok: false, code: 'signed_out' });
  assert.equal(out, 1);
  s.fail = null;
  assert.deepEqual(await p.load(), { ok: true });
  s.fail = { status: 404, code: 'pins.not_found' };
  assert.deepEqual(await p.remove('a'), { ok: true });
  assert.deepEqual(p.list(), []);
});
