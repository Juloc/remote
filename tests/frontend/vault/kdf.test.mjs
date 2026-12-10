import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { deriveMasterKey, masterPasswordHash, stretchKey, hkdfExpand, kdfParams, kdfWeaker, loadArgon2 } from '../../../src/Remote/Pages/Vault/kdf.js';
import { b64encode } from '../../../src/Remote/Pages/Vault/encstring.js';
import { masterKeyPbkdf2, loginHash, stretch } from './helpers.mjs';

const PBKDF2 = { kdf: 0, iterations: 100000 };

test('pbkdf2: master key and login hash equal the independent node:crypto computation', async () => {
  const mk = await deriveMasterKey('pässword (throwaway)', '  Test@Example.COM ', { kdf: 0, iterations: 100000 });
  const expected = masterKeyPbkdf2('pässword (throwaway)', 'test@example.com', 100000);
  assert.deepEqual(Buffer.from(mk), expected);
  assert.equal(await masterPasswordHash(mk, 'pässword (throwaway)'), loginHash(expected, 'pässword (throwaway)'));
});

test('pbkdf2: Bitwarden SDK vector (bitwarden-crypto master_key.rs test_password_hash_pbkdf2), email trimmed and lower-cased', async () => {
  for (const email of ['test@bitwarden.com', 'TEST@bitwarden.com', ' test@bitwarden.com']) {
    const mk = await deriveMasterKey('asdfasdf', email, PBKDF2);
    assert.equal(await masterPasswordHash(mk, 'asdfasdf'), 'wmyadRMyBZOH7P/a/ucTCbSghKgdzDpPqUnu/DAVtSw=');
  }
});

test('argon2id: Bitwarden SDK vector (master_key.rs test_password_hash_argon2id): salt = sha256(email), MiB to KiB', async () => {
  const mk = await deriveMasterKey('asdfasdf', 'test_salt', { kdf: 1, iterations: 4, memory: 32, parallelism: 2 });
  assert.equal(await masterPasswordHash(mk, 'asdfasdf'), 'PR6UjYmjmppTYcdyTiNbAhPJuQQOmynKbdEl1oyi/iQ=');
});

test('argon2id: the vendored library gives the reference vector of the Argon2 project (phc-winner-argon2 test.c, v=19 m=65536 t=2 p=1)', async () => {
  const argon2id = await loadArgon2();
  const tag = await argon2id({
    password: 'password', salt: 'somesalt', iterations: 2, memorySize: 65536, parallelism: 1, hashLength: 32, outputType: 'binary',
  });
  // $argon2id$v=19$m=65536,t=2,p=1$c29tZXNhbHQ$CTFhFdXPJO1aFaMaO6Mm5c8y7cJHAph8ArZWb2GRPPc
  assert.equal(Buffer.from(tag).toString('base64'), 'CTFhFdXPJO1aFaMaO6Mm5c8y7cJHAph8ArZWb2GRPPc=');
});

test('argon2id: an injected function is used and gets the salt sha256(email) and memory in KiB', async () => {
  let seen;
  const mk = await deriveMasterKey('pw', ' A@B.C ', { kdf: 1, iterations: 3, memory: 64, parallelism: 4 }, {
    argon2id: async (o) => { seen = o; return new Uint8Array(32).fill(7); },
  });
  assert.equal(mk.length, 32);
  assert.equal(seen.memorySize, 64 * 1024);
  assert.equal(seen.iterations, 3);
  assert.equal(seen.parallelism, 4);
  assert.equal(seen.hashLength, 32);
  assert.deepEqual(Buffer.from(seen.salt), createHash('sha256').update('a@b.c').digest());
});

test('stretch key: Bitwarden SDK vector (utils.rs test_stretch_kdf_key)', async () => {
  const mk = Uint8Array.from([31, 79, 104, 226, 150, 71, 177, 90, 194, 80, 172, 209, 17, 129, 132, 81, 138, 167, 69, 167, 254, 149, 2, 27, 39, 197, 64, 42, 22, 195, 86, 75]);
  const s = await stretchKey(mk);
  assert.deepEqual([...s.slice(0, 32)], [111, 31, 178, 45, 238, 152, 37, 114, 143, 215, 124, 83, 135, 173, 195, 23, 142, 134, 120, 249, 61, 132, 163, 182, 113, 197, 189, 204, 188, 21, 237, 96]);
  assert.deepEqual([...s.slice(32)], [221, 127, 206, 234, 101, 27, 202, 38, 86, 52, 34, 28, 78, 28, 185, 16, 48, 61, 127, 166, 209, 247, 194, 87, 232, 26, 48, 85, 193, 249, 179, 155]);
  const ind = stretch(Buffer.from(mk));
  assert.deepEqual(Buffer.from(s), Buffer.concat([ind.enc, ind.mac]));
});

test('hkdf expand: RFC 5869 test case 1 (expand part, 42 bytes, two blocks)', async () => {
  const prk = Buffer.from('077709362c2e32df0ddc3f0dc47bba6390b6c73bb50f9c3122ec844ad7c2b3e5', 'hex');
  const info = Buffer.from('f0f1f2f3f4f5f6f7f8f9', 'hex');
  const okm = await hkdfExpand(prk, info, 42);
  assert.equal(Buffer.from(okm).toString('hex'), '3cb25f25faacd57a90434f64d0362f2a2d2d0a90cf1a5a4c5db02d56ecc4c5bf34007208d5b887185865');
});

test('kdf params: both spellings of prelogin, defaults, and limits', () => {
  assert.deepEqual(kdfParams({ kdf: 0, kdfIterations: 600000 }), { kdf: 0, iterations: 600000 });
  assert.deepEqual(kdfParams({ kdf: 1, kdfIterations: 3, kdfMemory: 64, kdfParallelism: 4 }), { kdf: 1, iterations: 3, memory: 64, parallelism: 4 });
  assert.deepEqual(kdfParams({ kdfSettings: { kdfType: 1, iterations: 3, memory: 64, parallelism: 4 } }), { kdf: 1, iterations: 3, memory: 64, parallelism: 4 });
  assert.throws(() => kdfParams({ kdf: 0, kdfIterations: 10 }), { code: 'vault.kdf_params' });
  assert.throws(() => kdfParams({ kdf: 0, kdfIterations: 2_000_000_000 }), { code: 'vault.kdf_params' });
  assert.throws(() => kdfParams({ kdf: 1, kdfIterations: 3, kdfMemory: 4_000_000, kdfParallelism: 4 }), { code: 'vault.kdf_params' });
  assert.throws(() => kdfParams({ kdf: 9, kdfIterations: 3 }), { code: 'vault.kdf_params' });
});

test('base64 helper agrees with node', () => {
  const b = Uint8Array.from({ length: 70000 }, (_, i) => i % 251);
  assert.equal(b64encode(b), Buffer.from(b).toString('base64'));
});

test('kdf params: floors a hostile server cannot go below (PBKDF2 100000, Argon2id 2 rounds, 16 to 1024 MiB, 1 to 16 lanes)', () => {
  // the old Vaultwarden default of 100000 must still be accepted (the owner must not be locked out)
  assert.deepEqual(kdfParams({ kdf: 0, kdfIterations: 100000 }), { kdf: 0, iterations: 100000 });
  assert.throws(() => kdfParams({ kdf: 0, kdfIterations: 99999 }), { code: 'vault.kdf_params' });
  assert.throws(() => kdfParams({ kdf: 0, kdfIterations: 5000 }), { code: 'vault.kdf_params' });
  const argon = (iterations, memory, parallelism) => kdfParams({ kdf: 1, kdfIterations: iterations, kdfMemory: memory, kdfParallelism: parallelism });
  assert.deepEqual(argon(2, 16, 1), { kdf: 1, iterations: 2, memory: 16, parallelism: 1 });
  assert.deepEqual(argon(3, 1024, 16), { kdf: 1, iterations: 3, memory: 1024, parallelism: 16 });
  for (const bad of [[1, 64, 4], [2, 15, 4], [2, 8, 4], [3, 1025, 4], [3, 64, 0], [3, 64, 17], [65, 64, 4]]) assert.throws(() => argon(...bad), { code: 'vault.kdf_params' }, bad.join());
});

test('kdf weaker: PBKDF2 and Argon2id are compared by rounds and memory; Argon2id never goes back to PBKDF2', () => {
  const pb = (iterations) => ({ kdf: 0, iterations });
  const ar = (iterations, memory, parallelism = 4) => ({ kdf: 1, iterations, memory, parallelism });
  assert.equal(kdfWeaker(pb(100000), undefined), false);
  assert.equal(kdfWeaker(pb(100000), pb(600000)), true);
  assert.equal(kdfWeaker(pb(600000), pb(600000)), false);
  assert.equal(kdfWeaker(pb(900000), pb(600000)), false);
  assert.equal(kdfWeaker(ar(3, 64), pb(600000)), false, 'Argon2id after PBKDF2 is no downgrade');
  assert.equal(kdfWeaker(pb(900000), ar(3, 64)), true, 'PBKDF2 after Argon2id is');
  assert.equal(kdfWeaker(ar(3, 32), ar(3, 64)), true);
  assert.equal(kdfWeaker(ar(2, 64), ar(3, 64)), true);
  assert.equal(kdfWeaker(ar(3, 64, 1), ar(3, 64, 8)), false, 'the lanes do not count');
  assert.equal(kdfWeaker(ar(4, 128), ar(3, 64)), false);
  assert.equal(kdfWeaker(pb(1), { kdf: 7, iterations: 5 }), false, 'an unreadable memory counts as none');
});
