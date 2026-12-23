// The password questions of a terminal (no browser): node --test tests/frontend.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { looksLikePasswordPrompt, asksPassword } from '../../../src/Remote/Pages/Vault/vault-phone-logic.js';
import { createPromptWatch } from '../../../src/Remote/Pages/Vault/prompt-watch.js';
import { createSuggestion } from '../../../src/Remote/Pages/Vault/vault-ui-logic.js';
import { createClipHistory } from '../../../src/Remote/Pages/Sessions/clip-history.js';
import { createClipWire } from '../../../src/Remote/Pages/Sessions/clip-wire.js';

const PROMPTS = [
  '[sudo] password for anna: ', '[sudo] Passwort für anna: ', "anna@example.com's password: ", 'Password: ', 'Passwort: ',
  'Current password: ', 'New password: ', 'Retype new password: ', '(current) UNIX password: ', 'Aktuelles Passwort: ', 'Neues Passwort: ', 'Geben Sie ein neues Passwort ein: ', 'Geben Sie das neue Passwort erneut ein: ', 'Neues Kennwort eingeben: ',
  "Password for 'https://anna@example.com': ", 'Password for user anna: ', 'Passwort für Benutzer anna: ',
  "Enter passphrase for key '~/.ssh/id_ed25519': ", 'Enter passphrase (empty for no passphrase): ', 'Enter same passphrase again: ', 'Enter password: ',
];
const NOT = [
  '2026-12-23 10:00:01 sshd[7]: Failed password for root from 192.0.2.7 port 22 ssh2:', 'Dec 23 10:00:01 host app: password:', '[2026-12-23T10:00] password:', 'ERROR: wrong password:', 'error: invalid password:',
  'the password: was changed', 'password: hunter2', 'anna@host:~$ grep password', 'anna@host:~$ ', '', 'Sorry, try again.', '# password', 'x'.repeat(250) + ' password:',
];
for (const p of PROMPTS) test(`asks: ${p}`, () => assert.equal(looksLikePasswordPrompt(p), true));
for (const p of NOT) test(`does not ask: ${p.slice(0, 60)}`, () => assert.equal(looksLikePasswordPrompt(p), false));

test('inside an editor it does not count; inside tmux (alternate screen, nothing below) it does', () => {
  assert.equal(asksPassword({ line: 'Password:', alternate: true, textBelow: true }), false);
  assert.equal(asksPassword({ line: 'Password:', alternate: true, textBelow: false }), true);
  assert.equal(asksPassword({ line: 'Password:', alternate: false, textBelow: true }), true);
});

function watched() {
  const s = createSuggestion(), view = () => !!s.view({ ready: true, unlocked: false, hits: [] });
  const w = createPromptWatch({ prompt: () => s.prompt(), again: () => s.again(), answered: () => s.answered(), over: () => s.over() });
  const see = (line) => w.check({ asks: looksLikePasswordPrompt(line), line });
  return { s, w, see, shows: view };
}

test('a wrong password in one burst: the suggestion comes back', () => {
  const { s, w, see, shows } = watched();
  see('[sudo] password for anna: ');
  s.answered(); assert.equal(shows(), false);
  w.entered();
  see('[sudo] password for anna: ');          // "Sorry, try again." and the new prompt came together
  assert.equal(shows(), true);
});

test('a wrong password with a pause, and the message first: it comes back too', () => {
  const { w, see, shows } = watched();
  see('Password: '); w.entered();
  see(''); assert.equal(shows(), false);
  see('Sorry, try again.'); assert.equal(shows(), false);
  see('Password: '); assert.equal(shows(), true);
});

test('the cross holds for the whole command, not for the next one', () => {
  const { s, w, see, shows } = watched();
  see('Password: '); s.dismiss(); w.entered();
  see('Password: '); assert.equal(shows(), false);
  w.entered(); see(''); see('Sorry, try again.'); see('Password: '); assert.equal(shows(), false);
  w.entered(); see('anna@host:~$ ');
  see('Password: '); assert.equal(shows(), true);
});

test('the same question looked at again is no new one; Ctrl+C ends it', () => {
  const { s, see, shows } = watched();
  see('Password: '); s.dismiss(); see('Password: '); assert.equal(shows(), false);
  see('anna@host:~$ '); see('Password: '); assert.equal(shows(), true);
});

test('what is pasted or sent at a password question never enters the history', async () => {
  const history = createClipHistory();
  let asking = false;
  const typed = [];
  const wire = createClipWire({ history, conn: 'c', name: 'n', kind: 'ssh', say: () => {}, actions: { target: () => ({ kind: 'terminal', conn: 'c' }), type: (x) => typed.push(x), secret: () => asking } });
  await wire.deviceText('hello');
  await history.add({ kind: 'text', text: 'was copied before', from: {} });
  asking = true;
  await wire.deviceText('from-another-manager');
  await wire.insert(history.list().find((e) => e.text === 'was copied before'));
  await wire.paste({ read: async () => ({ text: 'pasted-secret' }), send: (x) => typed.push(x) });
  asking = false;
  await wire.deviceText('from-another-manager');          // not later either, also not as the echo of a machine
  assert.deepEqual(history.list().map((e) => e.text), ['hello']);
  assert.deepEqual(typed, ['was copied before', 'pasted-secret']);
});
