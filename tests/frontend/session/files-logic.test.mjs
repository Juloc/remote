// The file lists without a DOM: node --import ./tests/frontend/kit-resolve.mjs --test tests/frontend/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { askPatiently, dropPlan, downloadUrl, fmtSize, joinPath, mark, noMarks, numbered, parentOf, pathParts, percent, planUpload, progressText, resultText, MAX_DEPTH, MAX_ENTRIES, MAX_FILE } from '../../../src/Remote/Pages/Sessions/files-logic.js';

const say = (key, p) => key + (p ? ' ' + Object.values(p).join('|') : '');

test('a folder is a path of parts, and has a parent up to the root', () => {
  assert.deepEqual(pathParts('/home/anna'), [{ name: '/', path: '/' }, { name: 'home', path: '/home' }, { name: 'anna', path: '/home/anna' }]);
  assert.deepEqual(pathParts('/'), [{ name: '/', path: '/' }]);
  assert.deepEqual(['/home/a', '/home', '/'].map(parentOf), ['/home', '/', null]);
  assert.deepEqual([joinPath('/', 'a'), joinPath('/x', 'a')], ['/a', '/x/a']);
});

test('marking: a press, Ctrl, Shift from the anchor', () => {
  const order = ['a', 'b', 'c', 'd'];
  let s = mark(noMarks(), order, 'b');
  assert.deepEqual([...s.marked], ['b']);
  s = mark(s, order, 'd', { shift: true });
  assert.deepEqual([...s.marked], ['b', 'c', 'd']);
  s = mark(s, order, 'a', { shift: true });
  assert.deepEqual([...s.marked], ['a', 'b']);
  s = mark(s, order, 'a', { ctrl: true });
  assert.deepEqual([...s.marked], ['b']);
  s = mark(s, order, 'd', { ctrl: true });
  assert.deepEqual([...s.marked], ['b', 'd']);
});

test('a drop between lists copies; the same folder, a folder into itself and a switched-off server say why', () => {
  const rows = (conn, ...items) => ({ kind: 'rows', conn, items });
  const file = { path: '/x/f', isDirectory: false }, dir = { path: '/x/d', isDirectory: true };
  const into = (conn, folder) => ({ kind: 'folder', conn, folder });
  assert.deepEqual(dropPlan(rows('a', file), into('b', '/x')), { ok: true, action: 'copy' });
  assert.deepEqual(dropPlan(rows('a', file), into('a', '/y')), { ok: true, action: 'copy' });
  assert.deepEqual(dropPlan(rows('a', file, dir), into('a', '/x')), { ok: false, why: 'same' });
  assert.deepEqual(dropPlan(rows('a', dir), into('a', '/x/d')), { ok: false, why: 'itself' });
  assert.deepEqual(dropPlan(rows('a', dir), into('a', '/x/d/sub')), { ok: false, why: 'itself' });
  assert.deepEqual(dropPlan(rows('a', dir), into('b', '/x/d')), { ok: true, action: 'copy' });
  assert.deepEqual(dropPlan(rows('a', file), into('b', '/y'), false), { ok: false, why: 'off' });
});

test('a drop on the terminal: its own server types the path, another copies first; files of the computer go as before', () => {
  const rows = { kind: 'rows', conn: 'a', items: [{ path: '/x/f', isDirectory: false }] }, own = { kind: 'own' };
  const terminal = (conn) => ({ kind: 'terminal', conn, folder: '/x' });
  assert.deepEqual(dropPlan(rows, terminal('a')), { ok: true, action: 'type' });
  assert.deepEqual(dropPlan(rows, terminal('a'), false), { ok: true, action: 'type' });
  assert.deepEqual(dropPlan(rows, terminal('b')), { ok: true, action: 'copy-type' });
  assert.deepEqual(dropPlan(rows, terminal('b'), false), { ok: false, why: 'off' });
  assert.deepEqual(dropPlan(own, terminal('b')), { ok: true, action: 'pass' });
  assert.deepEqual(dropPlan(own, { kind: 'picture', conn: 'p' }, false), { ok: true, action: 'pass' });
  assert.deepEqual(dropPlan(own, { kind: 'folder', conn: 'a', folder: '/' }), { ok: true, action: 'upload' });
  assert.deepEqual(dropPlan(own, { kind: 'folder', conn: 'a', folder: '/' }, false), { ok: false, why: 'off' });
});

test('a dropped folder becomes its folders, parents first, and its files', () => {
  const file = (size = 1) => ({ size });
  const plan = planUpload([{ path: 'a/b/c.txt', file: file(3) }, { path: 'a/empty', dir: true }, { path: 'x', file: file(2) }]);
  assert.deepEqual(plan.folders, ['a', 'a/b', 'a/empty']);
  assert.deepEqual(plan.files.map((f) => [f.folder, f.name]), [['a/b', 'c.txt'], ['', 'x']]);
  assert.equal(plan.bytes, 5);
  assert.equal(plan.problem, '');
});

test('the limits of the server stop a drop before anything is sent', () => {
  const file = { size: 1 };
  assert.equal(planUpload([{ path: 'd/'.repeat(MAX_DEPTH + 1) + 'f', file }]).problem, 'too_deep');
  assert.equal(planUpload([{ path: 'd/'.repeat(MAX_DEPTH) + 'f', file }]).problem, '');
  assert.equal(planUpload(Array.from({ length: MAX_ENTRIES + 1 }, (_, i) => ({ path: 'f' + i, file }))).problem, 'too_many');
  assert.deepEqual([planUpload([{ path: 'big', file: { size: MAX_FILE + 1 } }]).problem, planUpload([]).problem], ['too_big', 'empty']);
});

test('the address a row carries to the desktop', () => {
  assert.equal(downloadUrl('https://example.com', 'c', '/x/a:b', 'a:b', false), 'application/octet-stream:a_b:https://example.com/api/remote/sftp/c?op=get&path=%2Fx%2Fa%3Ab');
});

test('the text of a transfer and of its end', () => {
  const task = { state: 'running', files: 3, totalFiles: 12, bytes: 40 * 1024 ** 2, totalBytes: 2.1 * 1024 ** 3 };
  assert.equal(progressText(task, say), 'rs.js.f.files 3|12, rs.js.f.bytes 40 MB|2,1 GB');
  assert.equal(progressText({ ...task, totalFiles: null }, say), 'rs.js.f.looking');
  assert.equal(progressText({ ...task, state: 'waiting' }, say), 'rs.js.f.waiting');
  assert.equal(percent({ bytes: 1, totalBytes: 4 }), 25);
  assert.equal(resultText({ state: 'done', skipped: 2, links: 1, partLeft: '.x' }, say), 'rs.js.f.done, rs.js.f.skipped 2, rs.js.f.links 1, rs.js.f.part_left .x');
  assert.equal(resultText({ state: 'failed', error: 'No.', errorName: 'n' }, say), 'No., n');
  assert.equal(fmtSize(512), '512 B');
  assert.equal(numbered('a.txt', 2), 'a (2).txt');
  assert.equal(numbered('.env', 3), '.env (3)');
});

test('the file door is asked again while all places are taken, and a question that no longer matters ends', async () => {
  const answers = [429, 429, 200], waits = [];
  const ask = async () => { const status = answers.shift(); return { status, json: async () => ({ path: '/home' }) }; };
  assert.deepEqual(await askPatiently('/x', { ask, wait: async (ms) => { waits.push(ms); } }), { status: 200, data: { path: '/home' } });
  assert.equal(waits.length, 2);
  const busy = await askPatiently('/x', { ask: async () => ({ status: 429, json: async () => ({ error: 'files.too_many' }) }), tries: 3, wait: async () => {} });
  assert.deepEqual(busy, { status: 429, data: { error: 'files.too_many' } });
  const ctl = new AbortController();
  assert.equal(await askPatiently('/x', { signal: ctl.signal, ask: async () => ({ status: 429, json: async () => ({}) }), wait: async () => ctl.abort() }), null);
  assert.deepEqual(await askPatiently('/x', { ask: async () => { throw new Error('offline'); } }), { status: 0, data: {} });
});
