import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes, createCipheriv, pbkdf2Sync } from 'node:crypto';
import { Vault } from '../../../src/Remote/Pages/Vault/vault.js';
import { VaultLock, KEY_SESSION, KEY_PIN, KEY_BIO, KEY_STARTED, KEY_KDF } from '../../../src/Remote/Pages/Vault/lock.js';
import { DeviceKey } from '../../../src/Remote/Pages/Vault/devicekey.js';
import { deriveMasterKey } from '../../../src/Remote/Pages/Vault/kdf.js';
import { makeAccount, cipherLogin } from './helpers.mjs';

// ---- Attrappen: Speicher, Geraeteschluessel-Speicher, Uhr, Passkey mit PRF ------------------------------------------
class FakeStorage {
  constructor() { this.m = new Map(); }
  getItem(k) { return this.m.has(k) ? this.m.get(k) : null; }
  setItem(k, v) { this.m.set(k, String(v)); }
  removeItem(k) { this.m.delete(k); }
  values() { return [...this.m.values()]; }
}
const newKeyStore = () => { const m = new Map(); return { m, get: async (n) => m.get(n) ?? null, put: async (n, k) => { m.set(n, k); }, delete: async (n) => { m.delete(n); } }; };

/** Ein Geraet mit Platz-Passkey: PRF-Ergebnis = SHA-256(Geheimnis des Geraets | Salz), wie es ein echter Authenticator festlegt. */
function fakeAuthenticator({ secret = randomBytes(32), prf = true, createGivesResult = true, cancel = false } = {}) {
  const calls = { create: [], get: [] };
  const result = (salt) => new Uint8Array(createHash('sha256').update(secret).update(Buffer.from(salt)).digest()).buffer;
  return {
    calls,
    async create(o) {
      calls.create.push(o);
      if (cancel) throw Object.assign(new Error('x'), { name: 'NotAllowedError' });
      const salt = o.publicKey.extensions.prf.eval.first;
      return {
        rawId: new Uint8Array([7, 7, 7, 7]).buffer,
        getClientExtensionResults: () => (prf ? { prf: { enabled: true, ...(createGivesResult ? { results: { first: result(salt) } } : {}) } } : {}),
      };
    },
    async get(o) {
      calls.get.push(o);
      if (cancel) throw Object.assign(new Error('x'), { name: 'NotAllowedError' });
      assert.equal(o.publicKey.userVerification, 'required');
      return { getClientExtensionResults: () => ({ prf: { results: { first: result(o.publicKey.extensions.prf.eval.first) } } }) };
    },
  };
}

function device(over = {}) {
  const d = { localStorage: new FakeStorage(), sessionStorage: new FakeStorage(), keyStore: newKeyStore(), time: 1_000_000, pinIterations: 1000, hostname: 'remote.example.com', credentials: fakeAuthenticator(), ...over };
  d.now = () => d.time;
  return d;
}
/** Eine Seite: ein neuer Vault und ein neues VaultLock auf dem gleichen Geraet. */
const ORIGIN = 'https://vault.example.com';
async function page(d, acc, { email = acc.email, origin = ORIGIN } = {}) {
  const vault = new Vault();
  const lock = new VaultLock(vault, d);
  await lock.useAccount(email, origin);
  return { vault, lock };
}
const unlockPw = async (lock, acc) =>
  lock.unlockWithPassword(await deriveMasterKey(acc.password, acc.email, { kdf: 0, iterations: acc.iterations }), acc.key);
const MIN = 60_000;
/** Ein Schluesselspeicher mit einem anderen Geraeteschluessel (anderes Geraet). */
async function keyStoreWithKey() {
  const k = newKeyStore();
  await new DeviceKey({ keyStore: k }).wrap(Uint8Array.of(1));
  return k;
}

test('master password unlock stores a session; the next page resumes it; items decrypt', async () => {
  const acc = makeAccount();
  const d = device();
  let { vault, lock } = await page(d, acc);
  assert.deepEqual(await unlockPw(lock, acc), { persisted: true });
  assert.equal(vault.unlocked, true);
  const stored = JSON.parse(d.localStorage.getItem(KEY_SESSION));
  assert.equal(stored.until, d.time + 15 * MIN);

  // the next page: a new Vault, locked, until resume() runs
  ({ vault, lock } = await page(d, acc));
  assert.equal(vault.unlocked, false);
  assert.equal(await lock.resume(), true);
  assert.equal(vault.unlocked, true);
  await vault.load([cipherLogin(acc, { id: 'a', name: 'X', username: 'u', password: 'pw1' })]);
  assert.equal(vault.items[0].login.password, 'pw1');
});

test('a wrong master password leaves no session and no marker', async () => {
  const acc = makeAccount();
  const d = device();
  const { lock } = await page(d, acc);
  const wrong = await deriveMasterKey('wrong (throwaway)', acc.email, { kdf: 0, iterations: acc.iterations });
  await assert.rejects(lock.unlockWithPassword(wrong, acc.key), { code: 'vault.unlock_failed' });
  assert.equal(d.localStorage.getItem(KEY_SESSION), null);
  assert.equal(d.sessionStorage.getItem(KEY_STARTED), null);
});

test('the session expires; an expired session is cleared and the vault stays locked', async () => {
  const acc = makeAccount();
  const d = device();
  await unlockPw((await page(d, acc)).lock, acc);
  d.time += 15 * MIN - 1;
  let p = await page(d, acc);
  assert.equal(await p.lock.resume(), true); // still inside; resume counts as use, so the end moves
  d.time += 15 * MIN;
  p = await page(d, acc);
  assert.equal(await p.lock.resume(), false);
  assert.equal(p.vault.unlocked, false);
  assert.equal(d.localStorage.getItem(KEY_SESSION), null);
});

test('touch moves the end forward (idle timeout) and reports an expired session', async () => {
  const acc = makeAccount();
  const d = device();
  const { vault, lock } = await page(d, acc);
  await unlockPw(lock, acc);
  await lock.setLockTime(1);
  for (let i = 0; i < 5; i++) { d.time += 50_000; assert.equal(lock.touch(), true); } // 250 s of use, one minute limit
  assert.equal(JSON.parse(d.localStorage.getItem(KEY_SESSION)).until, d.time + MIN);
  d.time += MIN;
  assert.equal(lock.touch(), false);
  assert.equal(vault.unlocked, false);
  assert.equal(d.localStorage.getItem(KEY_SESSION), null);
});

test("'browser' keeps the session in sessionStorage only; 'never' has no end", async () => {
  const acc = makeAccount();
  const d = device();
  let { vault, lock } = await page(d, acc);
  await lock.setLockTime('browser');
  await unlockPw(lock, acc);
  assert.equal(d.localStorage.getItem(KEY_SESSION), null);
  assert.equal(JSON.parse(d.sessionStorage.getItem(KEY_SESSION)).until, null);
  d.time += 1000 * 60 * MIN;
  ({ vault, lock } = await page(d, acc));
  assert.equal(await lock.resume(), true);
  // a browser restart: sessionStorage is gone, the vault is locked
  d.sessionStorage = new FakeStorage();
  ({ vault, lock } = await page(d, acc));
  assert.equal(await lock.resume(), false);

  // switching to 'never' moves a live session to localStorage with no end
  await lock.setLockTime(15);
  await unlockPw(lock, acc);
  await lock.setLockTime('never');
  assert.equal(JSON.parse(d.localStorage.getItem(KEY_SESSION)).until, null);
  d.time += 1000 * 60 * MIN;
  ({ vault, lock } = await page(d, acc));
  assert.equal(await lock.resume(), true);
  // and back to 'browser' moves it over
  await lock.setLockTime('browser');
  assert.equal(d.localStorage.getItem(KEY_SESSION), null);
  assert.notEqual(d.sessionStorage.getItem(KEY_SESSION), null);
  await assert.rejects(lock.setLockTime(5), { code: 'vault.setting_invalid' });
});

test('lockNow clears the session and the vault; PIN stays', async () => {
  const acc = makeAccount();
  const d = device();
  const { vault, lock } = await page(d, acc);
  await unlockPw(lock, acc);
  await lock.enablePin('471182');
  lock.lockNow();
  assert.equal(vault.unlocked, false);
  assert.equal(d.localStorage.getItem(KEY_SESSION), null);
  assert.notEqual(d.localStorage.getItem(KEY_PIN), null);
  assert.equal(await (await page(d, acc)).lock.resume(), false);
});

test('PIN: a second try while one runs is refused; an entry with its tries used up is not checked; a right PIN does not bring back a deleted entry', async () => {
  const acc = makeAccount();
  const d = device();
  let { lock } = await page(d, acc);
  await unlockPw(lock, acc);
  await lock.enablePin('471182');
  lock.lockNow();

  ({ lock } = await page(d, acc));
  const first = lock.unlockWithPin('0000').catch((e) => e);
  const second = await lock.unlockWithPin('0000').catch((e) => e);            // started while the first still derives
  assert.equal(second.code, 'vault.pin_busy');
  assert.equal((await first).triesLeft, 4, 'the refused call did not count');
  assert.equal(JSON.parse(d.localStorage.getItem(KEY_PIN)).tries, 1);
  assert.equal((await lock.unlockWithPin('0000').catch((e) => e)).triesLeft, 3, 'the next call is free again');

  // an entry whose tries are used up is refused before anything is derived, even with the right PIN
  const e = JSON.parse(d.localStorage.getItem(KEY_PIN));
  d.localStorage.setItem(KEY_PIN, JSON.stringify({ ...e, tries: 5 }));
  await assert.rejects(lock.unlockWithPin('471182'), { code: 'vault.pin_reset' });
  assert.equal(d.localStorage.getItem(KEY_PIN), null);

  // the entry is deleted while a right guess still derives: it is not written back and nothing opens
  d.localStorage.setItem(KEY_PIN, JSON.stringify({ ...e, tries: 0 }));
  const vault = new Vault();
  const l2 = new VaultLock(vault, d); await l2.useAccount(acc.email, ORIGIN);
  const right = l2.unlockWithPin('471182').catch((x) => x);
  d.localStorage.removeItem(KEY_PIN);
  assert.equal((await right).code, 'vault.pin_missing');
  assert.equal(d.localStorage.getItem(KEY_PIN), null);
  assert.equal(vault.unlocked, false);
});

test('PIN: right PIN unlocks and opens a session; wrong PIN counts down; the 5th wrong PIN deletes the entry', async () => {
  const acc = makeAccount();
  const d = device();
  let { lock } = await page(d, acc);
  await unlockPw(lock, acc);
  await assert.rejects(lock.enablePin('12'), { code: 'vault.pin_invalid' });
  for (const short of ['1234', '12345', '4711']) await assert.rejects(lock.enablePin(short), { code: 'vault.pin_invalid' }, short);
  await assert.rejects(lock.enablePin('12ab'), { code: 'vault.pin_invalid' });
  await assert.rejects(lock.enablePin('123456789'), { code: 'vault.pin_invalid' });
  await lock.enablePin('471182');
  assert.deepEqual(lock.settings(), { timeoutMinutes: 15, pin: true, biometric: false });
  lock.lockNow();

  const wrong = (l) => assert.rejects(l.unlockWithPin('0000'), { code: 'vault.pin_wrong' });
  let vault;
  ({ vault, lock } = await page(d, acc));
  let err = await lock.unlockWithPin('0000').catch((e) => e);
  assert.equal(err.code, 'vault.pin_wrong');
  assert.equal(err.triesLeft, 4);
  await wrong(lock); // 3 left
  await lock.unlockWithPin('471182'); // success resets the count
  assert.equal(vault.unlocked, true);
  assert.notEqual(d.localStorage.getItem(KEY_SESSION), null);
  assert.equal(JSON.parse(d.localStorage.getItem(KEY_PIN)).tries, 0);

  ({ vault, lock } = await page(d, acc));
  lock.lockNow();
  for (let i = 4; i >= 1; i--) assert.equal((await lock.unlockWithPin('1111').catch((e) => e)).triesLeft, i);
  await assert.rejects(lock.unlockWithPin('1111'), { code: 'vault.pin_reset' });
  assert.equal(d.localStorage.getItem(KEY_PIN), null);
  await assert.rejects(lock.unlockWithPin('471182'), { code: 'vault.pin_missing' }); // even the right one is too late
  assert.equal(vault.unlocked, false);
});

test('PIN uses 600000 PBKDF2 rounds by default', async () => {
  const acc = makeAccount();
  const seen = [];
  const subtle = {
    digest: (...a) => crypto.subtle.digest(...a),
    importKey: (...a) => crypto.subtle.importKey(...a),
    encrypt: (...a) => crypto.subtle.encrypt(...a),
    decrypt: (...a) => crypto.subtle.decrypt(...a),
    generateKey: (...a) => crypto.subtle.generateKey(...a),
    deriveKey: (alg, ...rest) => { if (alg.name === 'PBKDF2') seen.push(alg.iterations); return crypto.subtle.deriveKey(alg, ...rest); },
  };
  const d = device({ pinIterations: undefined, crypto: { subtle, getRandomValues: (a) => crypto.getRandomValues(a) } });
  const { lock } = await page(d, acc);
  await unlockPw(lock, acc);
  await lock.enablePin('123456');
  assert.deepEqual(seen, [600000]);
});

test('a PIN entry is useless with another device key (or none): the entry is deleted, master password needed', async () => {
  const acc = makeAccount();
  const d = device();
  let { lock } = await page(d, acc);
  await unlockPw(lock, acc);
  await lock.enablePin('471182');
  // same storage, but another browser profile's key store
  const other = { ...d, keyStore: newKeyStore() };
  other.now = d.now;
  const p = await page(other, acc);
  assert.equal(await p.lock.resume(), false); // the session cannot be read either
  assert.equal(d.localStorage.getItem(KEY_SESSION), null);
  const p2 = await page({ ...other, keyStore: await keyStoreWithKey() }, acc);
  await assert.rejects(p2.lock.unlockWithPin('471182'), { code: 'vault.pin_reset' });
  assert.equal(d.localStorage.getItem(KEY_PIN), null);
});

test('after a restart PIN needs the master password first, unless the lock time is never', async () => {
  const acc = makeAccount();
  const d = device();
  let { lock } = await page(d, acc);
  await unlockPw(lock, acc);
  await lock.enablePin('471182');
  await lock.enableBiometric();
  lock.lockNow();

  d.sessionStorage = new FakeStorage(); // the browser was restarted
  let p = await page(d, acc);
  assert.equal(p.lock.pinAvailable(), false);
  assert.equal(p.lock.biometricAvailable(), false);
  await assert.rejects(p.lock.unlockWithPin('471182'), { code: 'vault.master_first' });
  await assert.rejects(p.lock.unlockWithBiometric(), { code: 'vault.master_first' });
  assert.equal(JSON.parse(d.localStorage.getItem(KEY_PIN)).tries, 0); // a refused try is not counted

  await unlockPw(p.lock, acc); // master password: marker is written
  p.lock.lockNow();
  assert.equal(p.lock.pinAvailable(), true);
  await p.lock.unlockWithPin('471182');
  assert.equal(p.vault.unlocked, true);

  // 'never': no restart rule
  await p.lock.setLockTime('never');
  p.lock.lockNow();
  d.sessionStorage = new FakeStorage();
  p = await page(d, acc);
  assert.equal(p.lock.pinAvailable(), true);
  await p.lock.unlockWithBiometric();
  assert.equal(p.vault.unlocked, true);
});

test('biometric: enrol with PRF, unlock with it; the right passkey is needed', async () => {
  const acc = makeAccount();
  const auth = fakeAuthenticator();
  const d = device({ credentials: auth });
  let { lock } = await page(d, acc);
  await unlockPw(lock, acc);
  await lock.enableBiometric();
  assert.equal(lock.settings().biometric, true);
  const c = auth.calls.create[0].publicKey;
  assert.equal(c.rp.id, 'remote.example.com');
  assert.equal(c.authenticatorSelection.userVerification, 'required');
  assert.equal(c.authenticatorSelection.authenticatorAttachment, 'platform');
  assert.equal(c.extensions.prf.eval.first.length, 32);
  assert.equal(auth.calls.get.length, 0); // create gave the result already
  lock.lockNow();

  let p = await page(d, acc);
  await p.lock.unlockWithBiometric();
  assert.equal(p.vault.unlocked, true);
  const g = auth.calls.get[0].publicKey;
  assert.equal(g.userVerification, 'required');
  assert.deepEqual([...new Uint8Array(g.allowCredentials[0].id)], [7, 7, 7, 7]);
  assert.deepEqual([...g.extensions.prf.eval.first], [...c.extensions.prf.eval.first]);
  await p.vault.load([cipherLogin(acc, { id: 'a', name: 'X', username: 'u', password: 'pw1' })]);
  assert.equal(p.vault.items[0].login.password, 'pw1');

  // another passkey (another secret) yields other PRF bytes: the entry cannot be opened
  p.lock.lockNow();
  p = await page({ ...d, credentials: fakeAuthenticator() }, acc);
  await assert.rejects(p.lock.unlockWithBiometric(), { code: 'vault.biometric_failed' });
  assert.equal(p.vault.unlocked, false);
  assert.equal(p.lock.settings().biometric, true); // a failed try does not delete it

  // cancelled by the person
  p = await page({ ...d, credentials: fakeAuthenticator({ cancel: true }) }, acc);
  await assert.rejects(p.lock.unlockWithBiometric(), { code: 'vault.biometric_cancelled' });
});

test('biometric: result only on get() when create gives none; unsupported when PRF is missing', async () => {
  const acc = makeAccount();
  let auth = fakeAuthenticator({ createGivesResult: false });
  let d = device({ credentials: auth });
  let { lock } = await page(d, acc);
  await unlockPw(lock, acc);
  await lock.enableBiometric();
  assert.equal(auth.calls.get.length, 1);
  lock.lockNow();
  await (await page(d, acc)).lock.unlockWithBiometric();

  for (const credentials of [fakeAuthenticator({ prf: false }), undefined, {}]) {
    d = device({ credentials: credentials ?? null });
    ({ lock } = await page(d, acc));
    await unlockPw(lock, acc);
    await assert.rejects(lock.enableBiometric(), { code: 'vault.biometric_unsupported' });
    assert.equal(d.localStorage.getItem(KEY_BIO), null);
  }
  d = device({ credentials: fakeAuthenticator({ cancel: true }) });
  ({ lock } = await page(d, acc));
  await unlockPw(lock, acc);
  await assert.rejects(lock.enableBiometric(), { code: 'vault.biometric_cancelled' });
});

test('PIN and biometric can only be set up while the vault is open', async () => {
  const acc = makeAccount();
  const d = device();
  const { lock } = await page(d, acc);
  await assert.rejects(lock.enablePin('471182'), { code: 'vault.locked' });
  await assert.rejects(lock.enableBiometric(), { code: 'vault.locked' });
  await unlockPw(lock, acc);
  lock.lockNow();
  await assert.rejects(lock.enablePin('471182'), { code: 'vault.locked' });
});

test('entries of another account are wiped (session, PIN, biometric)', async () => {
  const acc = makeAccount();
  const d = device();
  const { lock } = await page(d, acc);
  await unlockPw(lock, acc);
  await lock.enablePin('471182');
  await lock.enableBiometric();
  assert.notEqual(d.localStorage.getItem(KEY_SESSION), null);

  const other = await page(d, acc, { email: 'someone.else@example.com' });
  for (const k of [KEY_SESSION, KEY_PIN, KEY_BIO]) assert.equal(d.localStorage.getItem(k), null, k);
  assert.equal(await other.lock.resume(), false);
  // the same account again (other spelling) keeps them
  const again = await device();
  const first = await page(again, acc);
  await unlockPw(first.lock, acc);
  const same = await page(again, acc, { email: '  PERSON@example.COM ' });
  assert.notEqual(again.localStorage.getItem(KEY_SESSION), null);
  assert.equal(await same.lock.resume(), true);
});

test('a lock without an account refuses everything', async () => {
  const lock = new VaultLock(new Vault(), device());
  await assert.rejects(lock.resume(), { code: 'vault.account_missing' });
  await assert.rejects(lock.unlockWithPin('471182'), { code: 'vault.account_missing' });
});

test('nothing in any storage contains the raw key (base64, url-safe base64, hex)', async () => {
  const acc = makeAccount();
  const d = device();
  const { lock } = await page(d, acc);
  await unlockPw(lock, acc);
  await lock.enablePin('471182');
  await lock.enableBiometric();
  await lock.setLockTime(60);
  const raw = Buffer.concat([acc.userEnc, acc.userMac]);
  const forms = (b) => [b.toString('base64'), b.toString('base64url'), b.toString('hex')];
  const needles = [raw, acc.userEnc, acc.userMac, raw.subarray(0, 16)].flatMap(forms);
  const all = [...d.localStorage.values(), ...d.sessionStorage.values()];
  assert.ok(all.length >= 4);
  for (const text of all) for (const n of needles) assert.ok(!text.includes(n), `found raw key material in ${text.slice(0, 40)}`);
  // the device key is not extractable, so nothing can read it out either
  const key = d.keyStore.m.get('device');
  assert.equal(key.extractable, false);
  // and each stored entry on its own is useless without it: the PIN entry does not decrypt with a PIN alone
  const pin = JSON.parse(d.localStorage.getItem(KEY_PIN));
  assert.ok(!('key' in pin) && pin.wrapped.length > 0);
});

test('forgetDevice deletes the device key and everything wrapped with it', async () => {
  const acc = makeAccount();
  const d = device();
  const { vault, lock } = await page(d, acc);
  await unlockPw(lock, acc);
  await lock.enablePin('471182');
  await lock.forgetDevice();
  assert.equal(vault.unlocked, false);
  assert.equal(d.keyStore.m.size, 0);
  for (const k of [KEY_SESSION, KEY_PIN, KEY_BIO]) assert.equal(d.localStorage.getItem(k), null);
  assert.equal(d.sessionStorage.getItem(KEY_STARTED), null);
});

test('a tab that could not store its session stays open until its page ends; one that had a session locks when the entry is gone', async () => {
  const acc = makeAccount();
  const d = device();
  const set = d.localStorage.setItem.bind(d.localStorage);
  d.localStorage.setItem = (k, v) => { if (k === KEY_SESSION) throw new Error('quota'); set(k, v); };
  let { vault, lock } = await page(d, acc);
  assert.deepEqual(await unlockPw(lock, acc), { persisted: false });
  assert.equal(lock.lostSession(), false);
  assert.equal(lock.touch(), true);
  assert.equal(vault.unlocked, true);

  const d2 = device();
  ({ vault, lock } = await page(d2, acc));
  await unlockPw(lock, acc);
  assert.equal(lock.touch(), true);
  d2.localStorage.removeItem(KEY_SESSION);                 // another tab locked
  assert.equal(lock.lostSession(), true);
  assert.equal(lock.touch(), false);
  assert.equal(vault.unlocked, false);

  // a resumed session counts too; lock time 'never' with the entry gone is locked as well
  await unlockPw(lock, acc);
  await lock.setLockTime('never');
  ({ vault, lock } = await page(d2, acc));
  assert.equal(await lock.resume(), true);
  d2.localStorage.removeItem(KEY_SESSION);
  assert.equal(lock.touch(), false);
  assert.equal(vault.unlocked, false);
});

test('entries are bound to the server too: the same e-mail at another origin wipes them all; old e-mail-only entries are invalid', async () => {
  const acc = makeAccount();
  const d = device();
  const { lock } = await page(d, acc);
  await unlockPw(lock, acc);
  await lock.enablePin('471182');
  await lock.enableBiometric();
  lock.rememberKdf({ kdf: 0, iterations: 100000 });
  const keys = [KEY_SESSION, KEY_PIN, KEY_BIO, KEY_KDF];
  for (const k of keys) assert.notEqual(d.localStorage.getItem(k), null, k);

  // another spelling of the same origin (case, default port, trailing slash) is the same server
  const same = await page(d, acc, { origin: 'HTTPS://Vault.Example.COM:443/' });
  for (const k of keys) assert.notEqual(d.localStorage.getItem(k), null, 'kept: ' + k);
  assert.equal(await same.lock.resume(), true);

  // another origin, same e-mail
  const other = await page(d, acc, { origin: 'https://evil.example.net' });
  for (const k of keys) assert.equal(d.localStorage.getItem(k), null, 'wiped: ' + k);
  assert.equal(await other.lock.resume(), false);
  await assert.rejects(page(d, acc, { origin: 'not an origin' }), { code: 'vault.base_url' });

  // entries made before the server was part of the id (acct = hash of the e-mail alone) are no longer valid
  const d2 = device();
  const p = await page(d2, acc);
  await unlockPw(p.lock, acc);
  const old = JSON.parse(d2.localStorage.getItem(KEY_SESSION));
  old.acct = Buffer.from(createHash('sha256').update('person@example.com').digest()).toString('base64');
  d2.localStorage.setItem(KEY_SESSION, JSON.stringify(old));
  const p2 = await page(d2, acc);
  assert.equal(d2.localStorage.getItem(KEY_SESSION), null);
  assert.equal(await p2.lock.resume(), false);
});

test('a PIN of 4 or 5 digits set before the minimum of 6 keeps working until it is changed', async () => {
  const acc = makeAccount();
  const d = device();
  let { lock } = await page(d, acc);
  await unlockPw(lock, acc);
  // an entry as the older version wrote it: the PIN key (PBKDF2, 1000 rounds in the tests) wraps the device-wrapped account key
  const inner = await new DeviceKey(d).wrap(Buffer.concat([acc.userEnc, acc.userMac]));
  const salt = randomBytes(16), iv = randomBytes(12);
  const key = pbkdf2Sync(Buffer.from('4711'), salt, 1000, 32, 'sha256');
  const c = createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([c.update(Buffer.from(inner)), c.final(), c.getAuthTag()]);
  d.localStorage.setItem(KEY_PIN, JSON.stringify({ v: 1, acct: JSON.parse(d.localStorage.getItem(KEY_SESSION)).acct, salt: salt.toString('base64'), wrapped: Buffer.concat([iv, ct]).toString('base64'), tries: 0 }));
  lock.lockNow();
  let p = await page(d, acc);
  d.sessionStorage.setItem(KEY_STARTED, '1');
  await p.lock.unlockWithPin('4711');
  assert.equal(p.vault.unlocked, true);
  // changing it needs 6 digits
  await assert.rejects(p.lock.enablePin('4711'), { code: 'vault.pin_invalid' });
  await p.lock.enablePin('471182');
  p.lock.lockNow();
  p = await page(d, acc);
  await p.lock.unlockWithPin('471182');
  assert.equal(p.vault.unlocked, true);
});
