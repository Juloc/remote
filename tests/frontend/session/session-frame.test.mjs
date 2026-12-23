import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { keepFromStage, createMsgState, STAGE_INPUT } from '../../../src/Remote/Pages/Sessions/session-frame.js';

const source = (name) => readFileSync(new URL('../../../src/Remote/Pages/Sessions/' + name, import.meta.url), 'utf8');

test('a tap on the overlay stays there and keeps its own effect', () => {
  const overlay = new EventTarget();
  keepFromStage(overlay);
  for (const type of STAGE_INPUT) {
    const e = new Event(type, { bubbles: true, cancelable: true });
    let stopped = false; e.stopPropagation = () => { stopped = true; };
    overlay.dispatchEvent(e);
    assert.ok(stopped, type);
    assert.ok(!e.defaultPrevented, type);
  }
});

test('everything the mouse and the gestures take from the stage is in the list', () => {
  const mouse = [...source('mouse.js').matchAll(/element\.addEventListener\('(\w+)'/g)].map((m) => m[1]);
  const touch = [...source('touch-ui.js').matchAll(/\b(touch(?:start|move|end|cancel)): /g)].map((m) => m[1]);
  assert.ok(mouse.length >= 4 && touch.length === 4);
  for (const type of [...mouse, ...touch]) assert.ok(STAGE_INPUT.includes(type), type);
});

test('on a phone a message with a button keeps its own line: a short note stands beside it, never over it', () => {
  const s = createMsgState(), save = { label: 'Save', run() {} };
  s.hold('file', 'report.pdf is ready', save);
  s.note('Copied');
  assert.deepEqual(s.lines(true).map((l) => [l.text, l.button?.label]), [['Copied', undefined], ['report.pdf is ready', 'Save']]);
  assert.deepEqual(s.lines(false).map((l) => l.text), ['Copied'], 'a computer has one line, as before');
  s.note('');
  assert.deepEqual(s.lines(true).map((l) => l.text), ['report.pdf is ready']);
});
test('a message put away stays away while its progress goes on, and comes back with another button or after its release', () => {
  const s = createMsgState(), cancel = { label: 'Cancel', run() {} };
  s.hold('xfer', '10 %', cancel);
  s.dismiss('xfer');
  s.hold('xfer', '20 %', cancel);
  assert.deepEqual(s.lines(true), []);
  s.hold('xfer', 'ready', { label: 'Save', run() {} });
  assert.equal(s.lines(true)[0].button.label, 'Save');
  s.release('xfer'); s.hold('xfer', '30 %', cancel);
  assert.equal(s.lines(true).length, 1);
});
