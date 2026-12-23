// Another session to the same target: the address, the mark, and a blocked window.
import test from 'node:test';
import assert from 'node:assert/strict';
import { extraUrl, isExtra, openExtra } from '../../../src/Remote/Pages/Sessions/extra-session.js';

test('the address is the same page with the mark, an old query is dropped', () => {
  assert.equal(extraUrl('/session/abc'), '/session/abc?extra=1');
  assert.equal(extraUrl('/session/abc?extra=1'), '/session/abc?extra=1');
});
test('only ?extra=1 marks a second session', () => {
  assert.ok(isExtra('?extra=1'));
  assert.ok(!isExtra('') && !isExtra('?extra=0') && !isExtra('?x=1'));
});
test('a window the browser refuses is reported, one that opens is not', () => {
  const calls = [];
  assert.equal(openExtra({ win: { open: (...a) => { calls.push(a); return {}; } }, pathname: '/session/x' }), 'opened');
  assert.deepEqual(calls[0], ['/session/x?extra=1', '_blank']);
  assert.equal(openExtra({ win: { open: () => null }, pathname: '/session/x' }), 'blocked');
  const asked = [], win = { open: () => null, baseDesk: { open: (...a) => { asked.push(a); return true; } } };
  assert.equal(openExtra({ win, pathname: '/session/x', name: 'Box', inDesk: true, now: () => 36 }), 'opened');
  assert.deepEqual(asked, [['/session/x?extra=1&n=10', 'Box']]);
  assert.ok(isExtra('?extra=1&n=10'));
});
