import test from 'node:test';
import assert from 'node:assert/strict';
import { PIN_KEYS, sections, unfoldedId, pressed, unlockMode, createSuggestion, spaced } from '../../../src/Remote/Pages/Vault/vault-ui-logic.js';
import { pinAfter } from '../../../src/Remote/Pages/Vault/vault-phone-logic.js';

const login = (id, name, username = '') => ({ id, name, type: 'login', login: { username, uris: [] } });
const items = [login('a', 'Office PC', 'admin'), login('b', 'Mail', 'post'), { id: 'n', name: 'Wifi', type: 'note' }, { ...login('d', 'Old'), deletedDate: '2026-01-01' }];
const hits = [{ item: items[0] }];

test('what fits stands first, everything else below; notes are in "all" and deleted entries nowhere', () => {
  const s = sections(items, hits);
  assert.deepEqual(s.fitting.map((e) => e.item.id), ['a']);
  assert.deepEqual(s.rest.map((e) => e.item.id), ['b', 'n']);
  assert.equal(s.total, 3);
});

test('the search narrows both lists, by name and user', () => {
  assert.deepEqual(sections(items, hits, ' wifi ').rest.map((e) => e.item.id), ['n']);
  assert.deepEqual(sections(items, hits, 'wifi').fitting, []);
  assert.deepEqual(sections(items, hits, 'admin').fitting.map((e) => e.item.id), ['a']);
  assert.equal(sections(items, hits, 'nothing').rest.length, 0);
});

test('the first fitting entry is unfolded until the person presses something; one at a time', () => {
  const { fitting } = sections(items, hits);
  assert.equal(unfoldedId(undefined, fitting), 'a');
  assert.equal(unfoldedId(undefined, []), null);
  assert.equal(pressed('a', 'a'), null);                  // a press on the open one folds it
  assert.equal(unfoldedId(null, fitting), null);
  assert.equal(unfoldedId(pressed('a', 'b'), fitting), 'b');
});

test('the PIN pad has 0 to 9 and a delete key', () => {
  assert.deepEqual(PIN_KEYS.filter(Boolean).sort(), ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', 'back']);
  let p = '';
  for (const k of ['1', '0', '0', '2', 'back', '0']) p = pinAfter(p, k);
  assert.equal(p, '1000');
});

test('a locked vault opens with PIN or fingerprint when set up, else with the master password', () => {
  assert.equal(unlockMode({ pin: true, biometric: false }), 'quick');
  assert.equal(unlockMode({ pin: false, biometric: true }), 'quick');
  assert.equal(unlockMode({ pin: false, biometric: false }), 'master');
});

const open = { ready: true, unlocked: true, hits };

test('the suggestion comes with a question and goes when the line no longer asks', () => {
  const s = createSuggestion();
  assert.equal(s.view(open), null);
  s.prompt();
  assert.deepEqual(s.view(open), { locked: false, hits });
  s.over();
  assert.equal(s.view(open), null);
});

test('after typing or the cross the same question does not bring it back, a new one does', () => {
  for (const end of ['answered', 'dismiss']) {
    const s = createSuggestion();
    s.prompt(); s[end]();
    s.prompt();                                             // the same question still on the line
    assert.equal(s.view(open), null, end);
    s.over(); s.prompt();
    assert.ok(s.view(open), end);
  }
});

test('several fitting entries are all offered, none means no suggestion, a locked vault offers unlocking', () => {
  const s = createSuggestion();
  s.prompt();
  assert.equal(s.view({ ...open, hits: [{ item: items[0] }, { item: items[1] }] }).hits.length, 2);
  assert.equal(s.view({ ...open, hits: [] }), null);
  assert.deepEqual(s.view({ ready: true, unlocked: false, hits: [] }), { locked: true });
  assert.equal(s.view({ ready: false, unlocked: false, hits: [] }), null);
});

test('a 2FA code is shown in two halves', () => {
  assert.equal(spaced('482913'), '482 913');
  assert.equal(spaced('12345678'), '12345678');
});
