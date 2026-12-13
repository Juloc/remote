// The login that is typed once and survives the question about a certificate (no browser): node --test tests/frontend.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLoginKeeper } from '../../../src/Remote/Pages/Sessions/login-keep.js';

const typed = { password: 'throwaway-pw', username: 'anna', domain: 'HOME' };

test('spending hands back the login without the password and keeps the rest', () => {
  const keeper = createLoginKeeper();
  assert.deepEqual(keeper.spend(typed), { password: undefined, username: 'anna', domain: 'HOME' });
  assert.equal(typed.password, 'throwaway-pw');
});

test('after a certificate question the login comes back whole, again and again', () => {
  const keeper = createLoginKeeper();
  const spent = keeper.spend(typed);
  assert.deepEqual(keeper.restore(spent), typed);
  assert.deepEqual(keeper.restore(spent), typed);
});

test('after clear nothing comes back: the given login stays as it is', () => {
  const keeper = createLoginKeeper();
  const spent = keeper.spend(typed);
  keeper.clear();
  assert.equal(keeper.isHeld(), false);
  assert.equal(keeper.restore(spent), spent);
});

test('a restore without a spend returns the given login', () => {
  const given = { password: undefined, username: undefined, domain: undefined };
  assert.equal(createLoginKeeper().restore(given), given);
});
