// The unseen typing field is one pixel wide. Without these three, every letter began a new line in the field that takes images, and the browser moved the page up to show it, until only white was left (30 Dec 2026).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../../../src/Remote/Assets/app.css', import.meta.url), 'utf8');
const rule = (selector) => css.split('\n').filter((l) => l.startsWith(selector + ' {')).join(' ');

test('the typing field keeps one line and shows nothing of it outside', () => {
  const field = rule('.rs-kbin');
  for (const part of ['white-space: pre;', 'overflow: hidden;', 'contain: strict;']) assert.ok(field.includes(part), part);
});
test('the page of a session cannot be scrolled by what is typed', () => assert.match(rule('.rs-session'), /overflow: clip;/));
