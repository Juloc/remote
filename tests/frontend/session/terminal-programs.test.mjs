// The notices of the terminal (program and folder in the text) and the program of a connection (no browser): node --test tests/frontend.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { programOf, noticeTexts } from '../../../src/Remote/Pages/Sessions/terminal-programs.js';

const tr = (key, p) => key + '|' + p.program + '|' + p.dir;      // shows what the text would be filled with

test('programOf: an ssh connection has its program, anything unknown is the shell', () => {
  assert.equal(programOf({ kind: 'ssh', program: 'claude' }), 'claude');
  assert.equal(programOf({ kind: 'ssh', program: 'codex' }), 'codex');
  assert.equal(programOf({ kind: 'ssh', program: 'nope' }), 'shell');
  assert.equal(programOf({ kind: 'rdp', program: 'claude' }), 'shell');
  assert.equal(programOf(null), 'shell');
});

test('noticeTexts: the program name and the work folder reach the text', () => {
  const conn = { id: 'x', name: 'n', kind: 'ssh', program: 'claude', workDir: '~/work' };
  assert.deepEqual(noticeTexts('program-missing dir-missing', conn, tr), ['term.noticeProgramMissing|claude|~/work', 'term.noticeDirMissing|claude|~/work']);
});

test('noticeTexts: a list, unknown codes dropped, a shell has no program name', () => {
  assert.deepEqual(noticeTexts(['tmux-missing', 'zzz'], { kind: 'ssh', program: 'shell' }, tr), ['term.noticeTmuxMissing||']);
  assert.deepEqual(noticeTexts('', null, tr), []);
});
