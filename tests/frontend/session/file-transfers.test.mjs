// The queue of copies and uploads: conflicts, order, polling. node --import ./tests/frontend/kit-resolve.mjs --test tests/frontend/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTransfers, HIDDEN_MS, KEPT_KEY, POLL_MS } from '../../../src/Remote/Pages/Sessions/file-transfers.js';
import { planUpload } from '../../../src/Remote/Pages/Sessions/files-logic.js';

const state = (more) => ({ ok: true, state: 'done', files: 1, totalFiles: 1, bytes: 1, totalBytes: 1, links: 0, skipped: 0, errorText: '', name: 'n', ...more });
const exists = { ok: false, code: 'files.exists', name: 'f' };
const storage = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) }; };

/** A server that answers from lists; `log` is what was asked of it. */
function setup({ copy = [], states = [], upload = [], answers = [], folders = [], hidden = false, store = storage() } = {}) {
  const log = [], waits = [];
  const client = {
    copy: async (c) => { log.push(['copy', c.path, c.conflict]); return copy.shift() ?? { ok: true, id: 'j' }; },
    state: async () => states.shift() ?? state(),
    cancel: async (id) => { log.push(['cancel', id]); return { ok: true }; },
    upload: async (u) => { log.push(['upload', u.folder, u.name, u.conflict]); u.onProgress(u.file.size); return upload.shift() ?? { ok: true, name: u.name }; },
  };
  const t = createTransfers({
    client, say: (k) => k, store, hidden: () => hidden, sleep: async (ms) => { waits.push(ms); },
    ask: async (info) => { log.push(['ask', info.name, info.many]); return answers.shift(); },
    makeFolder: async (f) => { log.push(['folder', f.path, f.name, f.conflict]); return folders.shift() ?? { ok: true, name: f.name, path: f.path + '/' + f.name }; },
  });
  return { t, log, waits, store };
}
const two = [{ path: '/a/f', name: 'f' }, { path: '/a/g', name: 'g' }];

test('several rows are copied one after the other, each asked about once', async () => {
  const s = setup({ copy: [exists, { ok: true, id: '1' }, exists, { ok: true, id: '2' }], answers: [{ choice: 'keepBoth', all: false }, { choice: 'skip', all: false }] });
  const tasks = await s.t.copy(two, 'from', 'to', '/x');
  assert.deepEqual(s.log, [['copy', '/a/f', 'ask'], ['ask', 'f', true], ['copy', '/a/f', 'keepBoth'], ['copy', '/a/g', 'ask'], ['ask', 'f', true]]);
  assert.deepEqual(tasks.map((x) => x.state), ['done', 'skipped']);
});

test('an answer for all is not asked again, and replace is sent only from it', async () => {
  const s = setup({ copy: [exists, { ok: true, id: '1' }, exists, { ok: true, id: '2' }], answers: [{ choice: 'replace', all: true }] });
  await s.t.copy(two, 'from', 'to', '/x');
  assert.deepEqual(s.log.map((l) => l.join(' ')), ['copy /a/f ask', 'ask f true', 'copy /a/f replace', 'copy /a/g ask', 'copy /a/g replace']);
});

test('the state is asked once a second, slower when hidden, until the copy is over or gone', async () => {
  const running = state({ state: 'running', bytes: 0 });
  const s = setup({ states: [running, { ok: false, code: 'files.unreachable' }, state({ placed: 'n (2)' })] });
  const [task] = await s.t.copy([two[0]], 'a', 'b', '/x');
  assert.deepEqual([task.state, task.placed], ['done', 'n (2)']);
  assert.deepEqual(s.waits, [POLL_MS, POLL_MS, POLL_MS]);
  assert.equal(s.store.getItem(KEPT_KEY), null);

  const gone = setup({ hidden: true, states: [{ ok: false, code: 'files.copy_gone', text: 'gone' }] });
  const [lost] = await gone.t.copy([two[0]], 'a', 'b', '/x');
  assert.deepEqual([lost.state, lost.error, gone.waits], ['failed', 'gone', [HIDDEN_MS]]);
});

test('a running copy comes back after the page was left', async () => {
  const store = storage();
  store.setItem(KEPT_KEY, JSON.stringify([{ job: 'j9', name: 'n', to: 'b', folder: '/x' }, { nonsense: 1 }]));
  const s = setup({ store });
  s.t.resume();
  assert.equal(s.t.tasks().length, 1);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(s.t.tasks()[0].state, 'done');
});

test('a waiting job that is cancelled never starts', async () => {
  const s = setup();
  const all = s.t.copy(two, 'a', 'b', '/x');
  await s.t.cancel(2);
  assert.deepEqual((await all).map((x) => x.state), ['done', 'cancelled']);
  assert.deepEqual(s.log, [['copy', '/a/f', 'ask']]);
});

const file = (size) => ({ size });
const dropped = planUpload([{ path: 'd/sub/a', file: file(2) }, { path: 'd/b', file: file(3) }]);

test('a dropped folder is made folder by folder and its files uploaded into them', async () => {
  const s = setup();
  const task = await s.t.upload(dropped, 'c', '/x', 'd');
  assert.deepEqual(s.log.map((l) => l.join(' ')), ['folder /x d ask', 'folder /x/d sub ask', 'upload /x/d/sub a ask', 'upload /x/d b ask']);
  assert.deepEqual([task.state, task.files, task.bytes, task.totalBytes], ['done', 2, 5, 5]);
});

test('replacing the folder merges what is below, keeping both goes into the numbered one', async () => {
  const merge = setup({ folders: [exists], answers: [{ choice: 'replace', all: false }] });
  await merge.t.upload(dropped, 'c', '/x', 'd');
  assert.deepEqual(merge.log.map((l) => l.join(' ')), ['folder /x d ask', 'ask f true', 'folder /x d replace', 'folder /x/d sub replace', 'upload /x/d/sub a replace', 'upload /x/d b replace']);

  const both = setup({ folders: [exists, { ok: true, name: 'd (2)', path: '/x/d (2)' }], answers: [{ choice: 'keepBoth', all: false }] });
  await both.t.upload(dropped, 'c', '/x', 'd');
  assert.equal(both.log.at(-1).join(' '), 'upload /x/d (2) b ask');
});

test('a skipped folder leaves out what is in it, and a failure ends the upload', async () => {
  const skip = setup({ folders: [exists], answers: [{ choice: 'skip', all: false }] });
  const skipped = await skip.t.upload(dropped, 'c', '/x', 'd');
  assert.deepEqual([skipped.state, skipped.skipped, skip.log.length], ['skipped', 2, 2]);

  const broken = setup({ upload: [{ ok: false, code: 'files.write_failed', text: 'no', partLeft: '.p' }] });
  const failed = await broken.t.upload(dropped, 'c', '/x', 'd');
  assert.deepEqual([failed.state, failed.error, failed.partLeft, broken.t.uploading()], ['failed', 'no', '.p', false]);
});
