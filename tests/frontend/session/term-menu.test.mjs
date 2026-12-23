// What the menu of the terminal holds (no browser): node --test tests/frontend.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { menuModel, visible, insertLine } from '../../../src/Remote/Pages/Sessions/term-menu-model.js';

const ids = (list) => list.map((r) => r.id + (r.arg ? ':' + r.arg : ''));
const path = (stat) => ({ type: 'path', value: '/srv/a.txt', name: 'a.txt', sure: true, stat });
const servers = [{ id: 's1', name: 'Web' }, { id: 's2', name: 'NAS' }];
const terminals = [{ key: 'k1', name: 'Build' }];

test('nothing under the pointer: paste, files, search; the rest under "Mehr"', () => {
  const m = menuModel({ target: { type: 'none' } });
  assert.equal(m.head, null);
  assert.deepEqual(ids(m.items), ['paste', 'files', 'search']);
  assert.deepEqual(ids(m.more), ['pasteFile', 'selectAll']);
  assert.deepEqual(ids(menuModel({ target: { type: 'none' }, selection: true }).more), ['copy', 'pasteFile', 'selectAll']);
});

test('a file: download, folder, the other servers, copy the path', () => {
  const m = menuModel({ target: path({ isDir: false, isLink: false }), servers });
  assert.equal(m.head, '/srv/a.txt');
  assert.deepEqual(ids(m.items), ['download', 'show', 'copyTo:s1', 'copyTo:s2', 'copyPath']);
  assert.ok(m.items.every((r) => !r.disabled));
  assert.deepEqual(m.items[0].params, { name: 'a.txt' });
  assert.deepEqual(ids(m.more), ['paste', 'files', 'search', 'pasteFile', 'selectAll']);          // nothing of the old menu is lost
});

test('while the server is asked the entries are grey; a folder comes as ZIP; a link is neither downloaded nor copied', () => {
  assert.ok(menuModel({ target: path(undefined), servers }).items.every((r) => r.disabled));
  assert.equal(menuModel({ target: path({ isDir: true }) }).items[0].key, 'rs.js.tm.download_zip');
  assert.deepEqual(ids(menuModel({ target: path({ isDir: false, isLink: true }), servers }).items), ['show', 'copyPath']);
});

test('a path that is not there: its entries go', () => {
  assert.deepEqual(ids(menuModel({ target: path(null), servers }).items), ['paste', 'files', 'search']);
  assert.equal(menuModel({ target: path(null) }).head, null);
});

test('an address: open and copy', () => {
  const m = menuModel({ target: { type: 'url', value: 'https://example.com/a' }, servers, terminals });
  assert.equal(m.head, 'https://example.com/a');
  assert.deepEqual(ids(m.items), ['open', 'copyLink']);
});

test('a marked text: copy, pin, the other terminals', () => {
  assert.deepEqual(ids(menuModel({ target: { type: 'text', value: 'ls -la' }, servers, terminals }).items), ['copy', 'pin', 'insert:k1']);
  assert.deepEqual(ids(menuModel({ target: { type: 'text', value: 'x' } }).items), ['copy', 'pin']);
});

test('every row has a text in both languages and an icon of the app', async () => {
  const { readFileSync } = await import('node:fs');
  const root = new URL('../../../src/Remote/', import.meta.url).pathname;
  const sprite = readFileSync(root + 'Pages/Sessions/sicons.js', 'utf8');
  const all = [{ target: { type: 'none' }, selection: true }, { target: path({ isDir: true }), servers }, { target: path({}), servers }, { target: { type: 'url', value: 'u' } }, { target: { type: 'text', value: 'x' }, terminals }]
    .map(menuModel).flatMap((m) => [...m.items, ...m.more]);
  for (const lang of ['de', 'en']) {
    const texts = readFileSync(root + `Texts/${lang}.txt`, 'utf8');
    for (const r of all) assert.match(texts, new RegExp(`^${r.key.replaceAll('.', '\\.')} = `, 'm'), r.key);
  }
  for (const r of all) assert.ok(sprite.includes(`'${r.icon}'`) || r.icon === 'clipboard', r.icon);
});

test('control and direction characters are shown as signs', () => {
  assert.equal(visible('a\u0000b\u001bc\u007f'), 'a␀b␛c␡');
  assert.equal(visible('x\u202egpj.exe'), 'x‹U+202E›gpj.exe');
  assert.equal(visible('a\u2066b\u200fc\u200bd\u009b'), 'a‹U+2066›b‹U+200F›c‹U+200B›d‹U+009B›');
  assert.equal(visible('Grüße 写 /tmp'), 'Grüße 写 /tmp');
});

test('a text for another terminal is one line and never runs', () => {
  assert.equal(insertLine('rm -rf x\n'), 'rm -rf x');
  assert.equal(insertLine('a\r\nb\rc\u2028d'), 'a b c d');
  assert.equal(insertLine('a\u001b[200~b\u0003c\u007f'), 'a[200~bc');
  assert.equal(insertLine('a\u202eb'), 'ab');
  assert.equal(insertLine('\n\n'), '');
  for (const bad of ['x\n', 'x\r', 'a\nb\n\n', 'x\u0085', 'x\u000b']) assert.doesNotMatch(insertLine(bad), /[\r\n\u0085\u000b]/);
});
