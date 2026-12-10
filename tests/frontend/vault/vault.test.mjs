import test from 'node:test';
import assert from 'node:assert/strict';
import { Vault } from '../../../src/Remote/Pages/Vault/vault.js';
import { deriveMasterKey, kdfParams, masterPasswordHash } from '../../../src/Remote/Pages/Vault/kdf.js';
import { VaultwardenApi } from '../../../src/Remote/Pages/Vault/api.js';
import { totpNow } from '../../../src/Remote/Pages/Vault/totp.js';
import { makeAccount, cipherLogin, cipherNote, encString, stretch } from './helpers.mjs';
import { randomBytes } from 'node:crypto';

const TOTP_SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'; // base32 of "12345678901234567890" (RFC 6238 seed)

test('end to end: a fake server, prelogin to login (with 2FA) to sync to unlock to password and TOTP', async () => {
  const acc = makeAccount({ iterations: 100000 });
  const ciphers = [
    cipherLogin(acc, { id: 'c1', name: 'Build server', username: 'admin', password: 'p@ss wörd', totp: `otpauth://totp/x?secret=${TOTP_SECRET}`, uris: [{ uri: 'rdp://build.example.com', match: null }, { uri: 'https://example.com', match: 1 }], notes: 'night shift', fields: [{ name: 'pin', value: '4711', type: 1 }] }),
    cipherLogin(acc, { id: 'c2', name: 'Own key item', username: 'u', password: 'secret2', uris: [{ uri: '192.0.2.7' }], itemKey: true }),
    cipherNote(acc, { id: 'n1', name: 'Wifi', notes: 'line1\nline2' }),
    { ...cipherLogin(acc, { id: 'o1', name: 'x' }), organizationId: 'org-1' },
    { id: 'k1', type: 3, organizationId: null, name: encString('Card', acc.userEnc, acc.userMac), card: {} },
    { ...cipherLogin(acc, { id: 'bad', name: 'broken' }), name: '2.AAAAAAAAAAAAAAAAAAAAAA==|AAAAAAAAAAAAAAAAAAAAAA==|' + Buffer.alloc(32).toString('base64') },
  ];
  let loggedWithCode = false;
  const fetch = async (url, init = {}) => {
    const path = new URL(url).pathname;
    const reply = (status, body) => ({ status, text: async () => JSON.stringify(body) });
    if (path === '/identity/accounts/prelogin') return reply(200, { kdf: 0, kdfIterations: acc.iterations });
    if (path === '/identity/connect/token') {
      const f = new URLSearchParams(init.body);
      if (f.get('password') !== acc.hash) return reply(400, { ErrorModel: { Message: 'Username or password is incorrect. Try again' } });
      if (!f.get('twoFactorToken')) return reply(400, { error: 'invalid_grant', TwoFactorProviders: ['0'], TwoFactorProviders2: { 0: null } });
      loggedWithCode = f.get('twoFactorToken') === '000111';
      return reply(200, { access_token: 'AT', refresh_token: 'RT', expires_in: 3600, Key: acc.key });
    }
    if (path === '/api/sync') return init.headers.Authorization === 'Bearer AT' ? reply(200, { profile: { key: acc.key }, ciphers, folders: [] }) : reply(401, {});
    return reply(404, {});
  };

  const api = new VaultwardenApi({ baseUrl: 'https://vault.example.com', fetch });
  const params = kdfParams(await api.prelogin(acc.email));
  const masterKey = await deriveMasterKey(acc.password, acc.email, params);
  const hash = await masterPasswordHash(masterKey, acc.password);
  let r = await api.login({ email: acc.email, hash, deviceId: 'd' });
  assert.equal(r.status, 'two_factor');
  r = await api.login({ email: acc.email, hash, deviceId: 'd', twoFactor: { provider: 0, token: '000111' } });
  assert.equal(r.status, 'ok');
  assert.ok(loggedWithCode);
  const sync = await api.sync(r.accessToken);

  const vault = new Vault();
  await vault.unlock(masterKey, r.key ?? sync.key);
  assert.equal(vault.unlocked, true);
  await vault.load(sync.ciphers);

  assert.deepEqual(vault.items.map((i) => i.name), ['Build server', 'Own key item', 'Wifi']);
  const b = vault.items.find((i) => i.id === 'c1');
  assert.equal(b.type, 'login');
  assert.equal(b.login.username, 'admin');
  assert.equal(b.login.password, 'p@ss wörd');
  assert.equal(b.notes, 'night shift');
  assert.deepEqual(b.login.uris, [{ uri: 'rdp://build.example.com', match: null }, { uri: 'https://example.com', match: 1 }]);
  assert.deepEqual(b.fields, [{ name: 'pin', value: '4711', type: 1 }]);
  assert.equal((await totpNow(b.login.totp, 59_000)).code, '287082');

  const own = vault.items.find((i) => i.id === 'c2');
  assert.equal(own.login.password, 'secret2'); // decrypted with the item's own key
  assert.equal(vault.items.find((i) => i.id === 'n1').notes, 'line1\nline2');
  assert.deepEqual(vault.skipped.map((s) => [s.id, s.reason]).sort(), [['bad', 'error'], ['k1', 'type'], ['o1', 'orgs']]);

  vault.lock();
  assert.equal(vault.unlocked, false);
  assert.deepEqual(vault.items, []);
  await assert.rejects(vault.load(ciphers), { code: 'vault.locked' });
});

test('a wrong master password fails to unlock with one clear code', async () => {
  const acc = makeAccount();
  const wrong = await deriveMasterKey('wrong password (throwaway)', acc.email, { kdf: 0, iterations: acc.iterations });
  await assert.rejects(new Vault().unlock(wrong, acc.key), { code: 'vault.unlock_failed' });
});

test('an account key that is not 64 bytes is refused', async () => {
  const acc = makeAccount();
  const s = stretch(acc.masterKey);
  const short = encString(randomBytes(32), s.enc, s.mac);
  await assert.rejects(new Vault().unlock(new Uint8Array(acc.masterKey), short), { code: 'vault.key_invalid' });
});

test('an Argon2id account works end to end with the vendored library', async () => {
  // the master key here comes from the vendored lib, the account key is wrapped with the node-side HKDF of that same key
  const email = 'argon@example.com', password = 'throwaway-argon';
  const mk = await deriveMasterKey(password, email, { kdf: 1, iterations: 2, memory: 16, parallelism: 1 });
  assert.equal(mk.length, 32);
  const s = stretch(Buffer.from(mk));
  const userEnc = randomBytes(32), userMac = randomBytes(32);
  const key = encString(Buffer.concat([userEnc, userMac]), s.enc, s.mac);
  const v = new Vault();
  await v.unlock(mk, key);
  await v.load([{ id: 'a', type: 1, organizationId: null, name: encString('A', userEnc, userMac), login: { username: null, password: encString('pw', userEnc, userMac), totp: null, uris: [] } }]);
  assert.equal(v.items[0].login.password, 'pw');
});

test('onRawKey sees the 64 account key bytes before they are zeroed; unlockWithUserKey opens with them', async () => {
  const acc = makeAccount();
  const masterKey = await deriveMasterKey(acc.password, acc.email, { kdf: 0, iterations: acc.iterations });
  let seen = null;
  const vault = new Vault();
  await vault.unlock(masterKey, acc.key, { onRawKey: (raw) => { seen = Uint8Array.from(raw); } });
  assert.deepEqual(Buffer.from(seen), Buffer.concat([acc.userEnc, acc.userMac]));

  const again = new Vault();
  const raw = Uint8Array.from(seen);
  await again.unlockWithUserKey(raw);
  assert.equal(again.unlocked, true);
  assert.ok(raw.every((b) => b === 0)); // the caller's bytes are zeroed
  await again.load([cipherLogin(acc, { id: 'a', name: 'X', username: 'u', password: 'pw' })]);
  assert.equal(again.items[0].login.password, 'pw');
  await assert.rejects(new Vault().unlockWithUserKey(new Uint8Array(32)), { code: 'vault.key_invalid' });

  // a wrong password never reaches the callback
  let called = false;
  const wrong = await deriveMasterKey('wrong (throwaway)', acc.email, { kdf: 0, iterations: acc.iterations });
  await assert.rejects(new Vault().unlock(wrong, acc.key, { onRawKey: () => { called = true; } }), { code: 'vault.unlock_failed' });
  assert.equal(called, false);
});
