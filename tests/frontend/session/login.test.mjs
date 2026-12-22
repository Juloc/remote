import test from 'node:test';
import assert from 'node:assert/strict';
import { isLoginError, asksUser, loginStep } from '../../../src/Remote/Pages/Sessions/login.js';

test('the sign-in errors, and when the box asks for the user', () => {
  for (const code of [769, 770, 771, 772]) assert.ok(isLoginError(code));
  assert.ok(!isLoginError(515));
  assert.equal(asksUser(769, 'vnc'), false);
  assert.equal(asksUser(770, 'vnc'), false);
  assert.equal(asksUser(771, 'vnc'), true);
  assert.equal(asksUser(772, 'vnc'), true);
  assert.equal(asksUser(769, 'rdp'), true);
});

test('a sign-in with a user name never talks of the VNC password', () => {
  // every text is its own attribute name, so the test sees which one was taken
  globalThis.document = { getElementById: () => ({ getAttribute: (name) => name }), documentElement: { lang: 'en' } };
  assert.notEqual(loginStep(771, 0, 'vnc').text, loginStep(770, 0, 'vnc').text);
  assert.notEqual(loginStep(772, 0, 'vnc').text, loginStep(769, 0, 'vnc').text);
  assert.equal(loginStep(772, 0, 'vnc').text, loginStep(769, 0, 'rdp').text);
});
