import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyPaste, MachineCopy, PasteGate } from '../../../src/Remote/Pages/Sessions/pc-paste.js';
import { NOTE } from '../../../src/Remote/Pages/Sessions/clipdiag.js';

const png = { name: 'image.png' };
test('cells with a picture of them are text, a screenshot and copied files are files', () => {
  assert.equal(classifyPaste({ types: ['text/plain', 'text/html', 'Files'], files: [png], plain: 'A\t1' }), 'text');
  assert.equal(classifyPaste({ types: ['Files'], files: [png] }), 'files');
  assert.equal(classifyPaste({ types: ['text/html', 'Files'], files: [png] }), 'files');
  assert.equal(classifyPaste({ types: ['text/plain', 'Files'], files: [{ name: 'a.pdf' }], plain: '/tmp/x/a.pdf\n' }), 'files');
  assert.equal(classifyPaste({ types: ['text/plain'], plain: 'x' }), 'text');
  assert.equal(classifyPaste({}), 'none');
});

test('what was copied on the machine is not written over, until the person was elsewhere', () => {
  const m = new MachineCopy();
  assert.equal(m.holds({ kind: 'text', plain: 'x' }), false);
  m.files(2);
  assert.equal(m.holds({ kind: 'text', plain: 'old text of the PC' }), true);
  m.away();
  assert.equal(m.holds({ kind: 'text', plain: 'new text of the PC' }), false);
  m.text('hello\r\nyou'); m.written('text');
  assert.equal(m.holds({ kind: 'text', plain: 'hello\nyou' }), true);
  assert.equal(m.holds({ kind: 'text', plain: 'other' }), false);
  m.text('not written here');
  assert.equal(m.holds({ kind: 'text', plain: 'older' }), true);
  m.image(); m.written('image');
  assert.equal(m.holds({ kind: 'files' }), true);
  m.replaced();
  assert.equal(m.holds({ kind: 'files' }), false);
  m.files(1); m.files(0);
  assert.equal(m.holds({ kind: 'none' }), false);
});

test('the key waits for the machine, and never for ever', async () => {
  const timers = [];
  const g = new PasteGate({ setTimer: (f, ms) => timers.push({ f, ms }) - 1, clearTimer: (i) => { timers[i] = null; }, now: () => 50 });
  let w = g.wait(); timers.at(-1).f();
  assert.equal(await w, 'timer');
  g.note({ acks: true, note: NOTE.status });
  w = g.wait(); g.note({ acks: true, note: NOTE.listAccepted });
  assert.equal(await w, 'accepted');
  w = g.wait(); g.note({ acks: true, note: NOTE.listRefused });
  assert.equal(await w, 'refused');
  assert.equal(await g.wait(40), 'accepted');       // taken while the files were still on their way
  w = g.wait(60); timers.at(-1).f();
  assert.equal(await w, 'timeout');
});
