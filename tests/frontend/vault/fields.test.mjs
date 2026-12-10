import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MASTER_FIELD, NO_SAVE_ATTRS, noSave } from '../../../src/Remote/Pages/Vault/vault-fields.js';

test('the master password field: not called password, autocomplete off, ignored by the common password managers', () => {
  assert.doesNotMatch(MASTER_FIELD.name, /pass|pwd/i);
  assert.doesNotMatch(MASTER_FIELD.id, /pass|pwd/i);
  assert.equal(NO_SAVE_ATTRS.autocomplete, 'off');
  assert.notEqual(NO_SAVE_ATTRS.autocomplete, 'current-password');
  const set = {};
  const input = { setAttribute: (k, v) => { set[k] = v; } };
  assert.equal(noSave(input), input);
  assert.deepEqual(set, { autocomplete: 'off', 'data-1p-ignore': '', 'data-lpignore': 'true' });
});

test('wiring: the unlock form builds the master field from these values and reads it by the same name', () => {
  const src = readFileSync(new URL('../../../src/Remote/Pages/Vault/vault-ui.js', import.meta.url), 'utf8');
  assert.match(src, /field\(MASTER_FIELD\.name, vt\('master'\), 'password', 'off', \{ id: MASTER_FIELD\.id \}\)/);
  assert.match(src, /v\(MASTER_FIELD\.name\)/);
  assert.match(src, /if \(type === 'password'\) noSave\(i\)/);
  assert.doesNotMatch(src, /current-password/);
  assert.doesNotMatch(src, /field\('password'/);
});
