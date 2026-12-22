import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { keepFromStage, STAGE_INPUT } from '../../../src/Remote/Pages/Sessions/session-frame.js';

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
