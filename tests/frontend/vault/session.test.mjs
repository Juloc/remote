import test from 'node:test';
import assert from 'node:assert/strict';
import { VaultSession, KEY_EMAIL, KEY_TOKEN, SYNC_MAX_AGE_MS } from '../../../src/Remote/Pages/Vault/vault-session.js';
import { KEY_SESSION, KEY_PIN, KEY_KDF } from '../../../src/Remote/Pages/Vault/lock.js';
import { makeAccount, cipherLogin, cipherNote } from './helpers.mjs';
import { makeVaultServer } from './fake-vaultwarden.mjs';

class FakeStorage {
  constructor() { this.m = new Map(); }
  getItem(k) { return this.m.has(k) ? this.m.get(k) : null; }
  setItem(k, v) { this.m.set(k, String(v)); }
  removeItem(k) { this.m.delete(k); }
  all() { return [...this.m.values()].join('\n'); }
}
const newStore = () => { const m = new Map(); return { m, get: async (n) => m.get(n) ?? null, put: async (n, k) => { m.set(n, structuredClone(k)); }, delete: async (n) => { m.delete(n); } }; };
const MIN = 60_000;

const acc = makeAccount({ email: 'Person@Example.com ', password: 'throwaway master password' });
const TOTP_SECRET = 'JBSWY3DPEHPK3PXP';
const ciphers = () => [
  cipherLogin(acc, { id: '11111111-1111-4111-8111-111111111111', name: 'Office PC', username: 'admin', password: 'p^4´`~äÖß€', totp: TOTP_SECRET, uris: [{ uri: 'rdp://192.0.2.10' }] }),
  cipherLogin(acc, { id: '22222222-2222-4222-8222-222222222222', name: 'Mail', username: 'post@example.com', password: 'mail-secret', uris: [{ uri: 'https://mail.example.com' }] }),
  cipherNote(acc, { id: '33333333-3333-4333-8333-333333333333', name: 'Wifi', notes: 'wifi note text' }),
];

/** Ein Geraet (Speicher des Browsers) und ein Server; `page()` ist eine neue Seitenladung auf dem gleichen Geraet. */
function setup({ twoFactorCode = null } = {}) {
  const server = makeVaultServer({ account: acc, ciphers: ciphers(), twoFactorCode });
  const d = { localStorage: new FakeStorage(), sessionStorage: new FakeStorage(), keyStore: newStore(), cacheStore: newStore(), pinIterations: 1000, hostname: 'remote.example.com', fetch: server.fakeFetch, time: 5_000_000 };
  d.now = () => d.time;
  const page = (person = 'person-a') => new VaultSession({ baseUrl: 'https://vault.example.com', person, deps: { ...d } });
  return { server, d, page };
}
const signIn = (s) => s.unlock({ email: 'person@example.com', password: acc.password });

test('master password unlock: items decrypt, the token and the cache are stored, nothing readable is', async () => {
  const { server, d, page } = setup();
  const s = page();
  assert.deepEqual(await signIn(s), { status: 'ok' });
  assert.equal(s.unlocked, true);
  assert.deepEqual(s.items.map((i) => i.name), ['Mail', 'Office PC', 'Wifi']);
  assert.equal(s.items.find((i) => i.name === 'Office PC').login.password, 'p^4´`~äÖß€');
  assert.deepEqual(JSON.parse(d.localStorage.getItem(KEY_EMAIL)), { v: 1, person: 'person-a', email: 'person@example.com' });
  assert.equal(server.state.logins, 1); assert.equal(server.state.syncs, 1);
  // the stored things are wrapped or encrypted: no token, key, password or name in clear
  const stored = d.localStorage.all() + d.sessionStorage.all() + JSON.stringify([...d.cacheStore.m.values()]);
  for (const secret of [[...server.state.refreshTokens][0], 'mail-secret', 'p^4', acc.password, 'Office PC', 'wifi note text']) assert.ok(!stored.includes(secret), `stored in clear: ${secret}`);
  assert.equal(d.cacheStore.m.get('sync').ciphers.length, 3);
});

test('the next page resumes at once from the cache; a cache older than 5 minutes is refreshed in the background', async () => {
  const { server, d, page } = setup();
  await signIn(page());
  const p2 = page();
  assert.equal(await p2.init(), true);
  assert.equal(p2.items.length, 3);
  assert.equal(server.state.syncs, 1, 'fresh cache: no new sync');
  d.time += SYNC_MAX_AGE_MS + 1000;
  const events = [];
  const p3 = page();
  p3.on((k) => events.push(k));
  assert.equal(await p3.init(), true);
  await p3.sync();                                  // joins the background sync that init started
  assert.equal(server.state.syncs, 2);
  assert.equal(server.state.refreshes, 1, 'the stored refresh token was used');
  assert.ok(events.includes('items'));
  // the refresh token rotated; the next page can still refresh
  d.time += SYNC_MAX_AGE_MS + 1000;
  const p4 = page(); await p4.init(); await p4.sync();
  assert.equal(server.state.syncs, 3);
});

test('lock drops memory and the session; PIN unlock opens from the cache without any request', async () => {
  const { server, d, page } = setup();
  const s = page();
  await signIn(s);
  await s.enablePin('471182');
  s.lockNow();
  assert.equal(s.unlocked, false); assert.deepEqual(s.items, []);
  assert.equal(d.localStorage.getItem(KEY_SESSION), null);
  const before = { ...server.state };
  const p = page();
  assert.equal(await p.init(), false);
  assert.equal(p.pinAvailable(), true);
  await assert.rejects(p.unlockWithPin('0000'), { code: 'vault.pin_wrong' });
  await p.unlockWithPin('471182');
  assert.equal(p.items.length, 3);
  assert.equal(server.state.syncs, before.syncs, 'no sync for a fresh cache');
  assert.equal(server.state.logins, before.logins);
});

test('a wrong master password stores nothing; an unknown account is the same answer', async () => {
  const { d, page } = setup();
  const s = page();
  await assert.rejects(s.unlock({ email: 'person@example.com', password: 'wrong' }), { code: 'vault.login_failed' });
  await assert.rejects(s.unlock({ email: 'other@example.com', password: acc.password }), { code: 'vault.login_failed' });
  assert.equal(s.unlocked, false);
  assert.equal(d.localStorage.getItem(KEY_EMAIL), null);
  assert.equal(d.localStorage.getItem(KEY_TOKEN), null);
  assert.equal(d.cacheStore.m.size, 0);
});

test('login in two steps: the code is asked for, a wrong code can be tried again, the key derivation runs once', async () => {
  const { server, page } = setup({ twoFactorCode: '123456' });
  const s = page();
  const first = await signIn(s);
  assert.equal(first.status, 'two_factor');
  assert.equal(s.unlocked, false);
  await assert.rejects(s.unlockTwoFactor({ token: '000000' }), { code: 'vault.two_factor_failed' });
  assert.deepEqual(await s.unlockTwoFactor({ token: '123 456' }), { status: 'ok' });
  assert.equal(s.unlocked, true);
  assert.equal(server.state.preloginCalls, 1);
  await assert.rejects(s.unlockTwoFactor({ token: '123456' }), { code: 'vault.login_failed' });   // nothing pending any more
});

test('a pending two-step login is dropped at its deadline, on a lock, and on a lock in another tab', async () => {
  const { d, page } = setup({ twoFactorCode: '123456' });
  const pendingGone = async (s) => assert.rejects(s.unlockTwoFactor({ token: '123456' }), { code: 'vault.login_failed' });   // the clock is back at the start: only a dropped login fails

  let s = page();
  await signIn(s);
  s.expirePending();
  d.time += 1000;
  s.expirePending();
  d.time -= 1000;
  assert.equal((await s.unlockTwoFactor({ token: '000000' }).catch((e) => e)).code, 'vault.two_factor_failed', 'before the deadline it still waits');
  const t0 = d.time;
  d.time += 5 * 60 * 1000 + 1;
  s.expirePending();
  d.time = t0;
  await pendingGone(s);

  s = page();
  await signIn(s);
  s.lockNow();
  await pendingGone(s);

  s = page();
  await signIn(s);
  s.storageChanged({ key: KEY_SESSION, newValue: null });
  await pendingGone(s);

  s = page();
  await signIn(s);
  s.storageChanged({ key: 'something.else', newValue: null });
  assert.equal((await s.unlockTwoFactor({ token: '000000' }).catch((e) => e)).code, 'vault.two_factor_failed', 'an unrelated key changes nothing');
});

test('a refresh token that Vaultwarden refuses is dropped; the cached items still open', async () => {
  const { server, d, page } = setup();
  await signIn(page());
  server.state.badRefresh = true;
  d.time += SYNC_MAX_AGE_MS + 1000;
  const p = page();
  assert.equal(await p.init(), true);
  await assert.rejects(p.sync(), { code: 'vault.session_expired' });
  assert.equal(p.items.length, 3);
  assert.equal(d.localStorage.getItem(KEY_TOKEN), null);
});

test('no cache and no way to sync: the page stays locked and says why', async () => {
  const { d, page } = setup();
  await signIn(page());
  d.cacheStore.m.clear();
  d.localStorage.removeItem(KEY_TOKEN);
  const p = page();
  assert.equal(await p.init(), false);
  assert.equal(p.unlocked, false);
  assert.equal(p.lastError.code, 'vault.session_expired');
});

test('forget this device deletes the session, the token, the e-mail, the cache and the device key', async () => {
  const { d, page } = setup();
  const s = page();
  await signIn(s);
  await s.enablePin('471182');
  await s.forgetDevice();
  assert.equal(d.localStorage.all(), '');
  assert.equal(d.sessionStorage.all(), '');
  assert.equal(d.cacheStore.m.size, 0);
  assert.equal(d.keyStore.m.size, 0);
  assert.equal(await page().init(), false);
});

test('another account on the same device: its first page drops the cache and the entries of the first', async () => {
  const { d, page } = setup();
  await signIn(page());
  const other = page();
  await other.lock.useAccount('someone-else@example.com', 'https://vault.example.com', 'person-a');
  d.localStorage.setItem(KEY_EMAIL, JSON.stringify({ v: 1, person: 'person-a', email: 'someone-else@example.com' }));
  const p = page();
  assert.equal(await p.init(), false);
  assert.equal(d.localStorage.getItem(KEY_SESSION), null);
  assert.equal(d.localStorage.getItem(KEY_TOKEN), null, 'a token of another account is dropped when read');
});

test('another person of Remote in the same browser profile gets nothing of the first one', async () => {
  const { d, page } = setup();
  await signIn(page('person-a'));
  assert.ok(d.localStorage.getItem(KEY_SESSION) && d.localStorage.getItem(KEY_TOKEN) && d.cacheStore.m.get('sync'));
  const b = page('person-b');
  assert.equal(b.email, '', 'the e-mail of person A is not shown to person B');
  assert.equal(await b.init(), false);
  assert.equal(b.unlocked, false);
  assert.equal(d.localStorage.getItem(KEY_SESSION), null);
  assert.equal(d.localStorage.getItem(KEY_TOKEN), null);
  assert.equal(d.localStorage.getItem(KEY_EMAIL), null);
  assert.equal(d.cacheStore.m.get('sync'), undefined);
  assert.equal(await page('person-a').init(), false, 'the vault of A is gone; A needs the master password again');
});

test('an e-mail kept before the vault was bound to a person is dropped with everything beside it', async () => {
  const { d, page } = setup();
  await signIn(page('person-a'));
  d.localStorage.setItem(KEY_EMAIL, 'person@example.com');
  const s = page('person-a');
  assert.equal(await s.init(), false);
  assert.equal(d.localStorage.getItem(KEY_EMAIL), null);
  assert.equal(d.localStorage.getItem(KEY_SESSION), null);
});

test('a session of person A cannot be resumed under the account hash of person B', async () => {
  const { d, page } = setup();
  await signIn(page('person-a'));
  const b = page('person-b');
  await b.lock.useAccount('person@example.com', 'https://vault.example.com', 'person-b');
  assert.equal(d.localStorage.getItem(KEY_SESSION), null, 'same e-mail and server, other person: the entry is dropped');
});

test('without a person from the page the vault neither opens nor resumes nor unlocks (fail closed)', async () => {
  const { d, page } = setup();
  await signIn(page('person-a'));
  for (const none of ['', null]) {
    const s = page(none);
    assert.equal(await s.init(), false);
    assert.equal(s.unlocked, false);
    assert.equal(s.lastError.code, 'vault.person_missing');
    assert.equal(s.email, '');
    await assert.rejects(signIn(s), { code: 'vault.person_missing' });
  }
  assert.notEqual(d.localStorage.getItem(KEY_SESSION), null, 'a page without a person does not wipe the person\'s own vault either');
  assert.equal(await page('person-a').init(), true);
});

test('matches and the two-factor code of an item', async () => {
  const { page } = setup();
  const s = page();
  await signIn(s);
  const hits = s.matches({ host: '192.0.2.10', port: 3389, protocol: 'rdp', user: 'admin' });
  assert.deepEqual(hits.map((h) => h.item.name), ['Office PC']);
  assert.deepEqual(s.matches({ host: '192.0.2.99', port: 3389, protocol: 'rdp' }), []);
  assert.equal(s.matches({ host: '192.0.2.99', protocol: 'rdp' }, hits[0].item.id)[0].remembered, true);
  const t = await s.totp(hits[0].item);
  assert.match(t.code, /^\d{6}$/); assert.ok(t.secondsLeft >= 1 && t.secondsLeft <= 30);
  assert.equal(await s.totp(s.items.find((i) => i.name === 'Mail')), null);
});

test('touch past the lock time locks; msUntilLock counts down', async () => {
  const { d, page } = setup();
  const s = page();
  await signIn(s);
  assert.equal(s.msUntilLock(), 15 * MIN);
  d.time += 5 * MIN;
  assert.equal(s.msUntilLock(), 10 * MIN);
  assert.equal(s.touch(), true);
  assert.equal(s.msUntilLock(), 15 * MIN);
  d.time += 16 * MIN;
  assert.equal(s.touch(), false);
  assert.equal(s.unlocked, false);
});

test('locking in one tab locks the other tabs: its next touch, the timer check and the storage event all lock', async () => {
  const { d, page } = setup();
  const a = page();
  await signIn(a);
  // a second tab of the same browser: same localStorage and device key, its own page
  const b = page();
  assert.equal(await b.init(), true);
  const c = page();
  assert.equal(await c.init(), true);
  a.lockNow();
  assert.equal(d.localStorage.getItem(KEY_SESSION), null);
  assert.equal(b.touch(), false, 'touch of a tab whose session entry is gone locks');
  assert.equal(b.unlocked, false);
  assert.deepEqual(b.items, []);
  assert.equal(c.checkLock(), true, 'the timer check of the interface locks too');
  assert.equal(c.unlocked, false);

  // the storage event: a removed session entry or PIN locks, a rewritten one (another tab's touch) does not
  const e = page(); await signIn(e);
  const f = page(); await f.init();
  f.storageChanged({ key: KEY_SESSION, newValue: '{"v":1}' });
  assert.equal(f.unlocked, true);
  f.storageChanged({ key: 'other', newValue: null });
  assert.equal(f.unlocked, true);
  f.storageChanged({ key: KEY_SESSION, newValue: null });
  assert.equal(f.unlocked, false);
  const g = page(); await g.init();                       // the entry is gone: nothing to open
  assert.equal(g.unlocked, false);
  await signIn(e);
  const h = page(); await h.init();
  h.storageChanged({ key: null, newValue: null });          // storage.clear()
  assert.equal(h.unlocked, false);
});

test('a server that asks for weaker key derivation than the last unlock is refused before anything is derived or sent', async () => {
  const strong = makeAccount({ email: 'Person@Example.com ', password: 'throwaway master password', iterations: 200000 });
  const weak = makeAccount({ email: 'Person@Example.com ', password: 'throwaway master password', iterations: 100000 });
  const server1 = makeVaultServer({ account: strong, ciphers: [] });
  const server2 = makeVaultServer({ account: weak, ciphers: [] });
  const d = { localStorage: new FakeStorage(), sessionStorage: new FakeStorage(), keyStore: newStore(), cacheStore: newStore(), pinIterations: 1000, hostname: 'remote.example.com', fetch: server1.fakeFetch, time: 5_000_000 };
  d.now = () => d.time;
  const page = () => new VaultSession({ baseUrl: 'https://vault.example.com', person: 'person-a', deps: { ...d } });
  await signIn(page());
  assert.equal(JSON.parse(d.localStorage.getItem(KEY_KDF)).iterations, 200000);
  assert.ok(!d.localStorage.getItem(KEY_KDF).includes('password'), 'only numbers are kept');

  d.fetch = server2.fakeFetch;                                  // the same address now answers with weaker values
  const s = page();
  await assert.rejects(signIn(s), { code: 'vault.kdf_weaker' });
  assert.equal(server2.state.logins, 0, 'no login hash was sent');
  assert.equal(s.unlocked, false);

  d.fetch = server1.fakeFetch;                                  // equal or stronger values are fine, and the memory is not lowered
  await signIn(page());
  // "forget this device" resets the memory: the weaker values are accepted again (a deliberate change of the person)
  await page().forgetDevice();
  assert.equal(d.localStorage.getItem(KEY_KDF), null);
  d.fetch = server2.fakeFetch;
  assert.deepEqual(await signIn(page()), { status: 'ok' });
});

test('the same e-mail at another server: its first page drops the token, the PIN and the memory of the first server', async () => {
  const { d, page } = setup();
  const s = page();
  await signIn(s);
  await s.enablePin('471182');
  assert.notEqual(d.localStorage.getItem(KEY_TOKEN), null);
  const other = new VaultSession({ baseUrl: 'https://other-vault.example.net', person: 'person-a', deps: { ...d } });
  assert.equal(await other.init(), false);
  for (const k of [KEY_SESSION, KEY_TOKEN, KEY_KDF, 'remote.vault.pin']) assert.equal(d.localStorage.getItem(k), null, k);
  assert.equal(await page().init(), false, 'and the first server needs the master password again (the entries are gone)');
});
