// What is under the pointer in a terminal (no browser): node --test tests/frontend.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contextAt, readRow, joinRows, MAX_ROWS, MAX_VALUE } from '../../../src/Remote/Pages/Sessions/term-context.js';

const WIDE = /[\u1100-\u115f\u2e80-\u9fff\uac00-\ud7a3\uff00-\uff60]/;
/** A line of xterm.js as the real one answers: a wide character takes two cells, the second of width 0. */
function xline(text, wrapped = false, cols = 0) {
  const cells = [];
  for (const ch of text) { const w = WIDE.test(ch) ? 2 : 1; cells.push([ch, w]); if (w === 2) cells.push(['', 0]); }
  while (cells.length < cols) cells.push(['', 1]);
  return { isWrapped: wrapped, length: cells.length, getCell: (x) => ({ getChars: () => cells[x][0], getWidth: () => cells[x][1] }) };
}
const screen = (...lines) => (y) => (y >= 0 && y < lines.length ? readRow(typeof lines[y] === 'string' ? xline(lines[y]) : lines[y]) : null);
/** The context under the first character of `at` in a one-line screen. */
const at = (text, needle, cwd = null) => contextAt(screen(text), 0, [...text.slice(0, text.indexOf(needle))].reduce((n, c) => n + (WIDE.test(c) ? 2 : 1), 0), { cwd });
const val = (text, needle, cwd) => at(text, needle, cwd)?.value ?? null;

const PATHS = [
  ['open /etc/hosts now', 'etc', '/etc/hosts'],
  ['see /etc/hosts.', 'hosts', '/etc/hosts'],
  ['(in /var/log/syslog)', 'var', '/var/log/syslog'],
  ['/usr/lib/a.so, /tmp/b', 'usr', '/usr/lib/a.so'],
  ['src/app.js:12: error', 'app', 'src/app.js'],
  ['at /srv/x/y.py:12:5', 'y.py', '/srv/x/y.py'],
  ['~/notes/todo.md', 'notes', '~/notes/todo.md'],
  ['cd ~', '~', '~'],
  ["ls: 'My File.txt'", 'File', 'My File.txt'],
  ['cat "/home/a/two words"', 'words', '/home/a/two words'],
  ['cat /home/a/My\\ File\\ (1).txt', 'File', '/home/a/My File (1).txt'],
  ['--out=/tmp/out.bin', 'tmp', '/tmp/out.bin'],
  ['./run.sh -v', 'run', './run.sh'],
  ['[/opt/app]', 'opt', '/opt/app'],
  ['drwxr-xr-x 2 a a 4096 Dokumente', 'Dokumente', 'Dokumente'],
  ['report(final).pdf', 'report', 'report(final).pdf'],
];
for (const [text, needle, want] of PATHS) {
  test(`path: ${text}`, () => {
    const c = at(text, needle, '/home/a');
    assert.equal(c?.kind, 'path');
    assert.equal(c.value, want);
  });
}

test('what the server is asked for: absolute, or relative to the home folder', () => {
  assert.equal(at('x /etc/hosts', 'etc').path, '/etc/hosts');
  assert.equal(at('x ~/a/b', 'a/b').path, 'a/b');
  assert.equal(at('x ~', '~').path, '');
  assert.equal(at('x docs/a.txt', 'docs', '/srv/app').path, '/srv/app/docs/a.txt');
  assert.equal(at('x ./a.txt', 'a.txt', '/').path, '/a.txt');
  assert.equal(at('x docs/', 'docs', '/srv').path, '/srv/docs');
  assert.equal(at('x docs/', 'docs', '/srv').name, 'docs');
});

test('relative names are offered only with a known folder; a plain word is not sure', () => {
  assert.equal(at('cat notes.txt', 'notes'), null);
  assert.equal(at('src/app.js', 'app'), null);
  assert.equal(at('cat notes.txt', 'notes', '/a').sure, true);
  assert.equal(at('total Makefile', 'Makefile', '/a').sure, false);
  assert.equal(at('file.a', 'file', '/a').sure, true);
  assert.equal(at('version 1.2.3 here', '1.2', '/a'), null);
  assert.equal(at("say 'hello world' now", 'world', '/a').sure, false);
});

test('a word that is no path', () => {
  for (const [text, needle] of [['a -rf b', '-rf'], ['ls --color', '--col'], ['x -o.txt', '-o.txt'], ['100 %', '100'], ['// comment', '//'], ['a / b', '/'], ['../secret', 'secret'], ['/etc/../shadow', 'shadow'],
    ['$HOME/x', 'HOME'], ['~root/x', 'root'], ['a@example.com:/srv/x', 'srv'], ['C:\\Temp\\a', 'Temp']]) {
    assert.equal(val(text, needle, '/home/a'), null, text);
  }
});

test('a name that starts with - counts only when it cannot be an option', () => {
  assert.equal(val("rm '-x.txt'", 'x.txt', '/a'), '-x.txt');
  assert.equal(at("rm '-x.txt'", 'x.txt', '/a').path, '/a/-x.txt');
  assert.equal(at('rm ./-x.txt', 'x.txt', '/a').path, '/a/-x.txt');
  assert.equal(val('rm -x.txt', 'x.txt', '/a'), null);
});

test('only http and https addresses; they win over a path inside', () => {
  assert.deepEqual([at('go https://example.com/a/b.html now', 'a/b').kind, val('go https://example.com/a/b.html now', 'a/b')], ['url', 'https://example.com/a/b.html']);
  assert.equal(val('(see http://example.com/x_(y)).', 'example'), 'http://example.com/x_(y)');
  assert.equal(val('<https://example.com/?q=1&r=2>', 'example'), 'https://example.com/?q=1&r=2');
  assert.equal(val('"https://example.com/a", then', 'example'), 'https://example.com/a');
  assert.equal(val('url=https://example.com/a.', 'example'), 'https://example.com/a');
  for (const bad of ['javascript:alert(1)', 'file:///etc/passwd', 'data:text/html,<b>', 'vbscript:x', 'ssh://example.com/x', 'ftp://example.com/x', 'xhttps://example.com', 'https://', 'JAVASCRIPT:alert(/x/)']) {
    const c = at(`a ${bad} b`, bad.slice(0, 4), '/home/a');
    assert.ok(c === null || c.kind !== 'url', bad);
    if (/^(javascript|file|data|vbscript|ssh|ftp)/i.test(bad)) assert.equal(c, null, bad);
  }
});

test('leftovers of escape sequences and direction characters', () => {
  assert.equal(val('\u001b[31m/etc/hosts\u001b[0m', 'etc'), null);          // a control character in it: not offered
  assert.equal(val('^[[31m /etc/hosts', 'etc'), '/etc/hosts');
  assert.equal(val('/tmp/a\u202egpj.exe', 'tmp'), '/tmp/a\u202egpj.exe');          // shown as a sign by the menu
  assert.equal(val('/tmp/a\u0085b', 'tmp'), null);
  assert.equal(val('https://example.com/\u0007evil', 'example'), 'https://example.com/');
});

test('very long lines and very long names', () => {
  assert.equal(val('/' + 'a'.repeat(MAX_VALUE + 5), 'a'), null);
  assert.equal(val('x'.repeat(20000) + ' /etc/hosts', 'etc'), '/etc/hosts');
  const rows = Array.from({ length: MAX_ROWS * 3 }, (_, i) => xline('a'.repeat(10), i > 0));
  const getRow = (y) => (y >= 0 && y < rows.length ? readRow(rows[y]) : null);
  const j = joinRows(getRow, 30);
  assert.ok(j.text.length <= MAX_ROWS * 10);
  assert.equal(j.cutStart, true);
  assert.equal(j.cutEnd, true);
  // a name cut off by the limit is not offered
  const long = Array.from({ length: 60 }, (_, i) => xline(i === 0 ? '/' + 'b'.repeat(9) : 'b'.repeat(10), i > 0));
  assert.equal(contextAt((y) => (y >= 0 && y < 60 ? readRow(long[y]) : null), 40, 3, {}), null);
});

test('wrapped lines are joined and the range spans both rows', () => {
  const getRow = screen(xline('cat /home/a/ver'), xline('ylong/name.txt', true), 'other');
  const c = contextAt(getRow, 1, 2, {});
  assert.equal(c.value, '/home/a/verylong/name.txt');
  assert.deepEqual(c.start, { row: 0, col: 4 });
  assert.deepEqual(c.end, { row: 1, col: 14 });
  assert.equal(contextAt(getRow, 2, 1, {}), null);
});

test('wide characters count as two columns', () => {
  const c = at('日本 /tmp/写真.png', 'tmp');
  assert.equal(c.value, '/tmp/写真.png');
  assert.deepEqual(c.start, { row: 0, col: 5 });
  assert.deepEqual(c.end, { row: 0, col: 18 });
  // the second cell of a wide character belongs to it
  assert.equal(contextAt(screen('/tmp/写真'), 0, 8, {}).value, '/tmp/写真');
  // a wide character that did not fit leaves an empty cell before the wrap: no space in the name
  const getRow = screen(xline('/tmp/abc', false, 9), xline('写.txt', true));
  assert.equal(contextAt(getRow, 0, 1, {}).value, '/tmp/abc写.txt');
});

test('the pointer beside the thing finds nothing', () => {
  const s = screen('see /etc/hosts.   end');
  assert.equal(contextAt(s, 0, 14, {}), null);          // the full stop
  assert.equal(contextAt(s, 0, 15, {}), null);          // a space
  assert.equal(contextAt(s, 0, 80, {}), null);
  assert.equal(contextAt(s, 5, 0, {}), null);
});
