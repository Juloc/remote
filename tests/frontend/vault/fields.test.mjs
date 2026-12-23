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
  const src = readFileSync(new URL('../../../src/Remote/Pages/Vault/vault-lock-view.js', import.meta.url), 'utf8');
  assert.match(src, /field\(MASTER_FIELD\.name, vt\('master'\), 'password', 'off', \{ id: MASTER_FIELD\.id \}\)/);
  assert.match(src, /v\(MASTER_FIELD\.name\)/);
  assert.match(src, /if \(type === 'password'\) noSave\(i\)/);
  assert.doesNotMatch(src, /current-password/);
  assert.doesNotMatch(src, /field\('password'/);
});

test('the 2FA code of the toast is kept in a closure, no copy of it sits in a data attribute of the page', () => {
  const read = (f) => readFileSync(new URL('../../../src/Remote/Pages/Vault/' + f, import.meta.url), 'utf8');
  for (const f of ['vault-toast.js', 'vault-actions.js', 'vault-list-view.js', 'vault-detail-view.js', 'vault-ui.js']) { assert.doesNotMatch(read(f), /dataset\.code/, f); assert.doesNotMatch(read(f), /data-code/, f); }
  assert.match(read('vault-actions.js'), /const again = \(code\) => async \(\) => guard\(\) && \(await copyText\(code\)\)/);
});
