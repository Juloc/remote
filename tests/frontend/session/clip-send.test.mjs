// What the page checks BEFORE it sends files or a folder to the machine: the limits of the server, the paths (no browser): node --test tests/frontend
import { test } from 'node:test';
import assert from 'node:assert/strict';

// the texts come from the page: here every text is its own attribute name followed by the values it was given
globalThis.document = { getElementById: () => ({ getAttribute: (a) => `${a} {name} {size} {max} {path}` }) };
const { planSend, itemsFromFiles, safeRelativePath, LIMITS } = await import('../../../src/Remote/Pages/Sessions/clip-send.js');

const file = (path, size) => ({ path, file: { size, name: path.split('/').pop(), type: '' } });
const limits = { fileBytes: 1000, files: 3, entries: 5 };

test('a file over the limit is refused with its name before anything is sent', () => {
  const r = planSend([file('a.txt', 10), file('big/b.bin', 1001)], limits);
  assert.equal(r.ok, false);
  assert.match(r.error, /clip-filetoobignamed/);
  assert.match(r.error, /big\/b\.bin/);
});

test('files that are each small but together over the limit are refused as a whole', () => {
  const r = planSend([file('a', 600), file('b', 600)], limits);
  assert.equal(r.ok, false);
  assert.match(r.error, /clip-totaltoobig/);
});

test('too many files or entries are refused; an empty single file too; a server that takes no files says so', () => {
  assert.match(planSend([file('a', 1), file('b', 1), file('c', 1), file('d', 1)], limits).error, /toomanyfiles/);
  assert.match(planSend([file('a', 1), { path: 'e1', dir: true }, { path: 'e2', dir: true }, { path: 'e3', dir: true }, { path: 'e4', dir: true }, { path: 'e5', dir: true }], limits).error, /toomanyentries/);
  assert.match(planSend([file('a', 0)], limits).error, /fileempty/);
  assert.match(planSend([file('a', 1)], { fileBytes: 0, files: 0, entries: 0 }).error, /nofiles/);
  assert.equal(planSend([], limits).error, '');
});

test('the relative paths of a folder are kept as they are and empty folders go after the files', () => {
  const r = planSend([file('Photos/2026/a.jpg', 5), { path: 'Photos/empty', dir: true }, file('Photos/b.jpg', 7)], limits);
  assert.equal(r.ok, true);
  assert.deepEqual(r.list.map((i) => [i.kind, i.path]), [[2, 'Photos/2026/a.jpg'], [2, 'Photos/b.jpg'], [3, 'Photos/empty']]);
  assert.equal(r.total, 12);
});

test('itemsFromFiles takes the path inside the folder that a folder picker gives (webkitRelativePath), else the name', () => {
  const items = itemsFromFiles([{ name: 'a.jpg', size: 1, webkitRelativePath: 'Photos/2026/a.jpg' }, { name: 'b.txt', size: 2, webkitRelativePath: '' }, null]);
  assert.deepEqual(items.map((i) => i.path), ['Photos/2026/a.jpg', 'b.txt']);
});

test('a path that climbs up, is absolute, names a drive or has empty parts is refused before sending', () => {
  for (const bad of ['../x.txt', 'a/../../x', '/etc/passwd', '\\\\server\\share\\x', 'C:\\x.txt', 'C:x', 'a//b', 'a/', '.', 'a/./b', '...', 'a/. ./b', 'a:b.txt/x', '']) {
    assert.equal(safeRelativePath(bad), false, bad);
    if (bad) assert.match(planSend([file(bad, 1)], limits).error || '', /badpath/, bad);
  }
  for (const ok of ['a.txt', 'dir/sub/a.txt', 'Ordner mit Leerzeichen/Ä ö.txt', 'dir\\sub\\a.txt']) assert.equal(safeRelativePath(ok), true, ok);
  assert.equal(safeRelativePath('x'.repeat(260)), false);
  assert.match(planSend([file('x'.repeat(260), 1)], limits).error, /pathtoolong/);
});

test('two entries that differ only in case are one name for the machine and are refused', () => {
  assert.match(planSend([file('A.txt', 1), file('a.TXT', 1)], limits).error, /duplicatename/);
});

test('the fallback limits are those of the server (2 GiB, 200 files, 255 entries)', () => {
  assert.deepEqual([LIMITS.fileBytes, LIMITS.files, LIMITS.entries], [2 * 1024 ** 3, 200, 255]);
});
