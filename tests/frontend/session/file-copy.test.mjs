// The browser's client of the doors that write to a computer (no browser): node --test tests/frontend
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFileCopy, MAX_UPLOAD } from '../../../src/Remote/Pages/Sessions/file-copy.js';

const say = (key) => (key === 'rs.err.unknown.code' ? '' : 'text of ' + key);
const answer = (status, data) => ({ ok: status < 300, status, json: async () => data });

function withFetch(...answers) {
  const calls = [];
  const client = createFileCopy({ say, fetch: async (url, init) => { calls.push({ url, ...init }); return answers.shift(); } });
  return { client, calls };
}

test('a copy is started with the token header and gives its id', async () => {
  const { client, calls } = withFetch(answer(200, { id: 'j1' }));
  assert.deepEqual(await client.copy({ from: 'a', path: '/x/f', to: 'b', folder: '/y' }), { ok: true, id: 'j1' });
  assert.equal(calls[0].url, '/api/remote/copy');
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[0].headers['X-Base'], '1');
  assert.deepEqual(JSON.parse(calls[0].body), { from: 'a', path: '/x/f', to: 'b', folder: '/y', conflict: 'ask' });
});

test('a refusal keeps the code, the name and the side, and has a text', async () => {
  const { client } = withFetch(answer(409, { error: 'files.exists', fields: { name: 'f' } }), answer(403, { error: 'files.host_key', fields: { side: 'to' } }), answer(500, { error: 'unknown.code' }));
  const exists = await client.copy({});
  assert.deepEqual([exists.ok, exists.code, exists.name, exists.text], [false, 'files.exists', 'f', 'text of rs.err.files.exists']);
  assert.equal((await client.copy({})).side, 'to');
  assert.equal((await client.copy({})).text, 'text of rs.err.files.upload_failed');
});

test('state and cancel ask the job of this id', async () => {
  const { client, calls } = withFetch(answer(200, { state: 'failed', error: 'files.length', files: 0 }), answer(204, null));
  const s = await client.state('j/1');
  assert.deepEqual([s.ok, s.state, s.errorText], [true, 'failed', 'text of rs.err.files.length']);
  assert.deepEqual(await client.cancel('j1'), { ok: true });
  assert.deepEqual([calls[0].url, calls[0].method, calls[1].url, calls[1].method], ['/api/remote/copy/j%2F1', 'GET', '/api/remote/copy/j1/cancel', 'POST']);
});

test('a broken line is a refusal, not an exception', async () => {
  const client = createFileCopy({ say, fetch: async () => { throw new TypeError('offline'); } });
  assert.equal((await client.state('j')).code, 'files.unreachable');
});

class FakeXhr {
  headers = {}; upload = {}; sent = null;
  open(method, url) { this.method = method; this.url = url; }
  setRequestHeader(k, v) { this.headers[k] = v; }
  send(body) { this.sent = body; }
  abort() { this.onabort(); }
  finish(status, data) { this.status = status; this.responseText = JSON.stringify(data); this.onload(); }
}
const file = { name: 'a b.txt', size: 3 };

function withXhr() {
  const made = [];
  const client = createFileCopy({ say, xhr: () => { const x = new FakeXhr(); made.push(x); return x; } });
  return { client, made };
}

test('an upload sends the file as the body and tells its progress', async () => {
  const { client, made } = withXhr();
  const seen = [];
  const run = client.upload({ conn: 'c1', folder: '/in box', file, conflict: 'keepBoth', onProgress: (a, b) => seen.push([a, b]) });
  const x = made[0];
  assert.equal(x.url, '/api/remote/sftp/c1/upload?path=%2Fin%20box&name=a%20b.txt&conflict=keepBoth');
  assert.equal(x.headers['X-Base'], '1');
  assert.equal(x.sent, file);
  x.upload.onprogress({ loaded: 2, total: 3, lengthComputable: true });
  x.finish(200, { name: 'a b (2).txt', bytes: 3 });
  assert.deepEqual(await run, { ok: true, name: 'a b (2).txt', bytes: 3 });
  assert.deepEqual(seen, [[2, 3]]);
});

test('an upload that is refused, cancelled or too large says so', async () => {
  const { client, made } = withXhr();
  const run = client.upload({ conn: 'c1', folder: '/', file });
  made[0].finish(403, { error: 'session.upload_off' });
  assert.equal((await run).code, 'session.upload_off');
  const stop = new AbortController();
  const cancelled = client.upload({ conn: 'c1', folder: '/', file, signal: stop.signal });
  stop.abort();
  assert.equal((await cancelled).code, 'cancelled');
  assert.equal((await client.upload({ conn: 'c1', folder: '/', file: { name: 'big', size: MAX_UPLOAD + 1 } })).code, 'files.upload_too_big');
  assert.equal(made.length, 2);
});
