import test from 'node:test';
import assert from 'node:assert/strict';
import { looksLikePasswordPrompt, floatBottom, isPhone, pinAfter, FLOAT_HEIGHT } from '../../../src/Remote/Pages/Vault/vault-phone-logic.js';

test('password prompts of ssh, sudo, su, passphrases and German systems are recognised', () => {
  for (const line of [
    'Password:', 'password: ', 'Passwort:', 'Kennwort:  ',
    "admin@192.0.2.20's password:", "admin@192.0.2.20's password: ",
    '[sudo] password for admin:', '[sudo] Passwort für admin:', 'Password for admin@example.com:',
    "Enter passphrase for key '/home/admin/.ssh/id_ed25519':", 'Enter passphrase for /home/admin/.ssh/id_rsa: ',
    'Current password:', 'Retype new password:', 'Enter PIN:',
  ]) assert.equal(looksLikePasswordPrompt(line), true, line);
});

test('ordinary lines are not prompts', () => {
  for (const line of [
    '', '   ', 'admin@host:~$ ', 'admin@host:~$ echo password', 'Last login: Mon Dec 7 10:00:00 2026', 'passwords are stored in the vault.',
    'Password: ******** accepted', 'Permission denied, please try again.', 'x'.repeat(300) + ' password:',
  ]) assert.equal(looksLikePasswordPrompt(line), false, line);
  assert.equal(looksLikePasswordPrompt(null), false);
  assert.equal(looksLikePasswordPrompt(undefined), false);
  assert.equal(looksLikePasswordPrompt(42), false);
});

test('the phone interface is for narrow screens and fingers', () => {
  assert.equal(isPhone({ matches: true }), true);
  assert.equal(isPhone({ matches: false }), false);
  assert.equal(isPhone(null), false);
});

test('the suggestion sits on the soft keyboard when it is open', () => {
  const r = floatBottom({ layoutHeight: 800, vv: { height: 500, offsetTop: 0 }, stageBottom: 700 });
  assert.equal(r.keyboard, true);
  assert.equal(r.bottom, 300);            // 800 - 500: the lower edge of the visual viewport is the top of the keyboard
});

test('the suggestion sits on the picture when there is no keyboard, and never below the visible part', () => {
  assert.deepEqual(floatBottom({ layoutHeight: 800, vv: { height: 800, offsetTop: 0 }, stageBottom: 640 }), { bottom: 160, keyboard: false, maxHeight: 800 });
  // the picture ends below the screen: the row stays in the visible part
  assert.equal(floatBottom({ layoutHeight: 800, vv: { height: 800, offsetTop: 0 }, stageBottom: 1500 }).bottom, 0);
  // the address bar has slid away a little: that is not a keyboard
  assert.equal(floatBottom({ layoutHeight: 800, vv: { height: 760, offsetTop: 0 }, stageBottom: 1500 }).keyboard, false);
});

test('a scrolled visual viewport moves the row with it, and the row stays inside it', () => {
  const r = floatBottom({ layoutHeight: 800, vv: { height: 400, offsetTop: 100 }, stageBottom: 700 });
  assert.equal(r.keyboard, true);
  assert.equal(r.bottom, 300);            // 800 - (100 + 400)
  const tiny = floatBottom({ layoutHeight: 800, vv: { height: 20, offsetTop: 0 }, stageBottom: 700 });
  assert.equal(tiny.bottom, 800 - FLOAT_HEIGHT);
});

test('no visual viewport and no picture: the lower edge of the screen', () => {
  assert.equal(floatBottom({ layoutHeight: 800, vv: null, stageBottom: NaN }).bottom, 0);
});

test('the PIN pad: digits up to eight, back, clear', () => {
  let p = '';
  for (const k of '1234') p = pinAfter(p, k);
  assert.equal(p, '1234');
  assert.equal(pinAfter(p, 'back'), '123');
  assert.equal(pinAfter('', 'back'), '');
  assert.equal(pinAfter(p, 'clear'), '');
  assert.equal(pinAfter('12345678', '9'), '12345678');
  assert.equal(pinAfter('12', 'x'), '12');
});
