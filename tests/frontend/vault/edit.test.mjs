import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { Vault } from '../../../src/Remote/Pages/Vault/vault.js';
import { VaultSession } from '../../../src/Remote/Pages/Vault/vault-session.js';
import { VaultwardenApi } from '../../../src/Remote/Pages/Vault/api.js';
import { importSymKey } from '../../../src/Remote/Pages/Vault/encstring.js';
import { buildEditRequest, selfCheck, validateEdit, isDirty, HISTORY_MAX } from '../../../src/Remote/Pages/Vault/vault-edit.js';
import { makeAccount, cipherLogin, cipherNote, decEString, encString, stretch, REVISION } from './helpers.mjs';
import { makeVaultServer } from './fake-vaultwarden.mjs';
import { deriveMasterKey } from '../../../src/Remote/Pages/Vault/kdf.js';

const acc = makeAccount({ email: 'Person@Example.com ', password: 'throwaway master password' });
const ID = { login: '11111111-1111-4111-8111-111111111111', key: '22222222-2222-4222-8222-222222222222', note: '33333333-3333-4333-8333-333333333333', org: '44444444-4444-4444-8444-444444444444' };

/** The independent side: open an EncString with node:crypto only, MAC checked first. */
function open(str, encKey, macKey) {
  const [iv, ct, mac] = str.slice(2).split('|').map((p) => Buffer.from(p, 'base64'));
  const want = createHmac('sha256', macKey).update(Buffer.concat([iv, ct])).digest();
  assert.ok(want.length === mac.length && timingSafeEqual(want, mac), 'MAC of a new EncString does not verify');
  return decEString(str, encKey).toString('utf8');
}
const withUserKey = (str) => open(str, acc.userEnc, acc.userMac);
/** The item key of a cipher that has its own (decrypted by node with the account key). */
const itemKeyOf = (c) => { const k = decEString(c.key, acc.userEnc); return { enc: k.subarray(0, 32), mac: k.subarray(32) }; };

const ciphers = () => [
  cipherLogin(acc, {
    id: ID.login, name: 'Office PC', username: 'admin', password: 'old-secret', totp: 'JBSWY3DPEHPK3PXP', notes: 'night shift',
    uris: [{ uri: 'rdp://192.0.2.10', match: 3 }, { uri: 'https://example.com/login' }],
    fields: [{ name: 'bios', value: 'bios-pw', type: 1 }, { name: 'room', value: '4', type: 0 }, { name: 'flag', value: 'true', type: 2 }, { name: 'linked', value: null, type: 3, linkedId: 100 }],
    extra: { folderId: 'f0000000-0000-4000-8000-000000000001', favorite: true, reprompt: 1, archivedDate: '2026-11-01T00:00:00.000000Z', unknownTop: { keep: [1, 2, 3] }, passwordHistory: null },
    loginExtra: { autofillOnPageLoad: true, passwordRevisionDate: '2026-06-01T00:00:00.000000Z', fido2Credentials: [{ credentialId: '2.AAAAAAAAAAAAAAAAAAAAAA==|AAAAAAAAAAAAAAAAAAAAAA==|' + Buffer.alloc(32).toString('base64'), counter: 'x' }], unknownLogin: 'kept' },
  }),
  cipherLogin(acc, { id: ID.key, name: 'Own key', username: 'u', password: 'pw1', uris: [{ uri: '192.0.2.7' }], itemKey: true }),
  cipherNote(acc, { id: ID.note, name: 'Wifi', notes: 'line1\nline2' }),
  { ...cipherLogin(acc, { id: ID.org, name: 'Org item' }), organizationId: 'org-1' },
];

const FIXED = ciphers();                                           // one set: every call of ciphers() draws new random IVs
const fresh = () => structuredClone(FIXED);

async function unlockedVault(list = fresh()) {
  const mk = await deriveMasterKey(acc.password, acc.email, { kdf: 0, iterations: acc.iterations });
  const v = new Vault();
  await v.unlock(mk, acc.key);
  await v.load(list);
  return v;
}
const copy = (m) => structuredClone(m);

test('the request keeps everything that is not edited and encrypts what is (checked with node:crypto, MAC first)', async () => {
  const v = await unlockedVault();
  const h = await v.beginEdit(ID.login);
  const e = copy(h.model);
  e.name = '  Office PC (new)  '; e.username = 'root'; e.notes = 'day shift'; e.password = 'new-secret'; e.totp = '  GEZDGNBVGY3TQOJQ  ';
  e.uris[1].uri = 'https://example.com/new';                     // changed text
  e.uris.push({ src: null, uri: ' ssh://192.0.2.11 ', match: null });
  e.fields[1].value = '5';                                       // "room" edited
  e.fields.push({ src: null, name: 'pin', value: '4711', type: 1 });
  const key = await v.itemKey(h.raw);
  const { body, seals } = await buildEditRequest({ raw: h.raw, original: h.model, edited: e, key, now: Date.parse('2026-12-10T12:00:00Z') });
  await selfCheck(seals, key);

  const raw = FIXED[0];
  // not edited: carried over as they were
  for (const k of ['type', 'folderId', 'favorite', 'reprompt', 'archivedDate', 'key', 'organizationId', 'secureNote', 'card', 'identity', 'unknownTop']) assert.deepEqual(body[k], raw[k], k);
  assert.equal(body.lastKnownRevisionDate, REVISION);
  for (const k of ['id', 'revisionDate', 'creationDate', 'object', 'edit', 'deletedDate', 'attachments', 'permissions', 'collectionIds', 'viewPassword']) assert.ok(!(k in body), `${k} is in the request`);
  assert.deepEqual(body.login.fido2Credentials, raw.login.fido2Credentials);
  assert.equal(body.login.autofillOnPageLoad, true);
  assert.equal(body.login.unknownLogin, 'kept');
  assert.equal(body.login.uris[0].uri, raw.login.uris[0].uri, 'an address that was not touched keeps its EncString');
  assert.equal(body.login.uris[0].match, 3, 'and its match type');
  assert.deepEqual(body.fields[0], raw.fields[0]);               // "bios" untouched
  assert.deepEqual(body.fields[2], raw.fields[2]);               // yes/no field untouched
  assert.deepEqual(body.fields[3], raw.fields[3]);               // linked field untouched

  // edited: new EncStrings that an independent reader opens with the account key
  assert.equal(withUserKey(body.name), 'Office PC (new)');
  assert.equal(withUserKey(body.notes), 'day shift');
  assert.equal(withUserKey(body.login.username), 'root');
  assert.equal(withUserKey(body.login.password), 'new-secret');
  assert.equal(withUserKey(body.login.totp), 'GEZDGNBVGY3TQOJQ');
  assert.equal(body.login.passwordRevisionDate, '2026-12-10T12:00:00.000Z');
  assert.equal(withUserKey(body.login.uris[1].uri), 'https://example.com/new');
  assert.equal(body.login.uris[1].uriChecksum, null);
  assert.equal(withUserKey(body.login.uris[2].uri), 'ssh://192.0.2.11');
  assert.equal(body.login.uris[2].match, null);
  assert.equal(body.login.uris.length, 3);
  assert.equal(withUserKey(body.fields[1].name), 'room'); assert.equal(withUserKey(body.fields[1].value), '5'); assert.equal(body.fields[1].type, 0);
  assert.equal(body.fields.length, 5);
  assert.equal(withUserKey(body.fields[4].name), 'pin'); assert.equal(withUserKey(body.fields[4].value), '4711'); assert.equal(body.fields[4].type, 1);
  assert.equal(body.fields[4].linkedId, null);
  // nothing of the clear text is in the request
  const text = JSON.stringify(body);
  for (const plain of ['new-secret', 'old-secret', 'root', 'Office', 'day shift', '4711', 'bios-pw']) assert.ok(!text.includes(plain), `clear text in request: ${plain}`);
  // the new EncStrings are fresh (a new iv each), not the old ones
  assert.notEqual(body.login.password, raw.login.password);
});

test('an unchanged form changes nothing: every EncString is the original one, nothing is sealed', async () => {
  const v = await unlockedVault();
  const h = await v.beginEdit(ID.login);
  assert.equal(isDirty(h.model, copy(h.model)), false);
  const { body, seals } = await buildEditRequest({ raw: h.raw, original: h.model, edited: copy(h.model), key: await v.itemKey(h.raw) });
  assert.equal(seals.length, 0);
  const raw = FIXED[0];
  assert.equal(body.name, raw.name); assert.equal(body.notes, raw.notes);
  assert.deepEqual(body.login, raw.login);
  assert.deepEqual(body.fields, raw.fields);
  assert.equal('passwordHistory' in body && body.passwordHistory, null);
});

test('an item with its own key is written with that key and never with the account key', async () => {
  const v = await unlockedVault();
  const h = await v.beginEdit(ID.key);
  const e = copy(h.model); e.name = 'Own key (new)'; e.password = 'pw2';
  const { body } = await buildEditRequest({ raw: h.raw, original: h.model, edited: e, key: await v.itemKey(h.raw) });
  const own = itemKeyOf(FIXED[1]);
  assert.equal(open(body.name, own.enc, own.mac), 'Own key (new)');
  assert.equal(open(body.login.password, own.enc, own.mac), 'pw2');
  assert.equal(body.key, h.raw.key, 'the key of the item is kept');
  assert.throws(() => withUserKey(body.name), /MAC/);
  // the history entry of the old password is written with the same key
  assert.equal(open(body.passwordHistory[0].password, own.enc, own.mac), 'pw1');
});

test('password history like Bitwarden: the old password first, now as its date, at most 5; same password adds none', async () => {
  const hist = Array.from({ length: 5 }, (_, i) => ({ password: encString('h' + i, acc.userEnc, acc.userMac), lastUsedDate: `2026-0${i + 1}-01T00:00:00.000000Z` }));
  const v = await unlockedVault([cipherLogin(acc, { id: ID.login, name: 'A', password: 'cur', extra: { passwordHistory: hist } })]);
  const h = await v.beginEdit(ID.login);
  const key = await v.itemKey(h.raw);
  const e = copy(h.model); e.password = 'next';
  const { body } = await buildEditRequest({ raw: h.raw, original: h.model, edited: e, key, now: Date.parse('2026-12-10T12:00:00Z') });
  assert.equal(body.passwordHistory.length, HISTORY_MAX);
  assert.equal(withUserKey(body.passwordHistory[0].password), 'cur');
  assert.equal(body.passwordHistory[0].lastUsedDate, '2026-12-10T12:00:00.000Z');
  assert.deepEqual(body.passwordHistory.slice(1), hist.slice(0, 4), 'older entries keep their order and their EncStrings; the oldest falls off');

  const same = copy(h.model); same.name = 'B';
  const r = await buildEditRequest({ raw: h.raw, original: h.model, edited: same, key });
  assert.deepEqual(r.body.passwordHistory, hist);
  assert.equal(r.body.login.passwordRevisionDate, undefined);
});

test('removing and clearing: a removed address and field leave, an emptied value becomes null, empty new rows are dropped', async () => {
  const v = await unlockedVault();
  const h = await v.beginEdit(ID.login);
  const e = copy(h.model);
  e.uris.splice(0, 1);                                            // remove the first address
  e.uris.push({ src: null, uri: '   ', match: null });           // an empty new row
  e.fields.splice(0, 1);                                          // remove "bios"
  e.fields.push({ src: null, name: '', value: '', type: 0 });
  e.notes = '';
  const { body } = await buildEditRequest({ raw: h.raw, original: h.model, edited: e, key: await v.itemKey(h.raw) });
  assert.equal(body.login.uris.length, 1);
  assert.equal(body.login.uris[0].uri, FIXED[0].login.uris[1].uri);
  assert.deepEqual(body.fields.map((f) => f.type), [0, 2, 3], 'the yes/no and linked fields stay where they were');
  assert.equal(body.notes, null);
});

test('a secure note: name and notes, no login in the request', async () => {
  const v = await unlockedVault();
  const h = await v.beginEdit(ID.note);
  assert.deepEqual(Object.keys(h.model).sort(), ['fields', 'name', 'notes', 'uris']);
  const e = copy(h.model); e.notes = 'line1\nline3 ä€';
  const { body } = await buildEditRequest({ raw: h.raw, original: h.model, edited: e, key: await v.itemKey(h.raw) });
  assert.equal(withUserKey(body.notes), 'line1\nline3 ä€');
  assert.equal(body.login, null);
  assert.deepEqual(body.secureNote, { type: 0 });
  assert.equal(body.type, 2);
});

test('validation shows every wrong field at once', () => {
  assert.deepEqual(validateEdit({ name: ' ', uris: [{ uri: 'rdp://192.0.2.10' }, { uri: 'two words' }, { uri: '' }, { uri: 'http://' }] }), { ok: false, errors: { name: 'name_required', uris: { 1: 'uri_invalid', 3: 'uri_invalid' } } });
  assert.deepEqual(validateEdit({ name: 'x', uris: [{ uri: '192.0.2.7' }, { uri: 'host:22' }, { uri: 'https://example.com/a?b=c' }, { uri: '  ' }] }), { ok: true, errors: {} });
});

test('the self-check refuses a seal that does not read back the same, and says nothing about the text', async () => {
  const v = await unlockedVault();
  const h = await v.beginEdit(ID.login);
  const key = await v.itemKey(h.raw);
  const e = copy(h.model); e.password = 'new-secret-xyz';
  // a crypto that flips the first byte of what it is asked to encrypt: the seal is well formed and has a valid MAC, but reads back different
  const real = globalThis.crypto;
  const bad = { getRandomValues: (a) => real.getRandomValues(a), subtle: new Proxy(real.subtle, { get: (t, p) => (p === 'encrypt' ? (alg, k, data) => { const d = new Uint8Array(data); d[0] ^= 1; return t.encrypt(alg, k, d); } : t[p].bind(t)) }) };
  const { seals } = await buildEditRequest({ raw: h.raw, original: h.model, edited: e, key, deps: { crypto: bad } });
  await assert.rejects(selfCheck(seals, key), (err) => err.code === 'vault.edit_selfcheck' && !/new-secret/.test(err.message));
  const { seals: good } = await buildEditRequest({ raw: h.raw, original: h.model, edited: e, key });
  await selfCheck(good, key);
});

test('beginEdit and canEdit: only own logins and notes, not trashed, not read-only', async () => {
  const list = fresh();
  list.push(cipherLogin(acc, { id: 'ro', name: 'Read only', extra: { edit: false } }), cipherLogin(acc, { id: 'trash', name: 'Trashed', extra: { deletedDate: '2026-11-01T00:00:00.000000Z' } }));
  const v = await unlockedVault(list);
  assert.equal(v.canEdit(ID.login), true); assert.equal(v.canEdit(ID.note), true);
  assert.equal(v.canEdit(ID.org), false);                         // skipped: not in the vault at all
  assert.equal(v.canEdit('ro'), false); assert.equal(v.canEdit('trash'), false); assert.equal(v.canEdit('nope'), false);
  await assert.rejects(v.beginEdit('ro'), { code: 'vault.edit_readonly' });
  await assert.rejects(v.beginEdit('nope'), { code: 'vault.edit_missing' });
  const h = await v.beginEdit(ID.login);
  assert.deepEqual(h.model.fields.map((f) => [f.src, f.name, f.type]), [[0, 'bios', 1], [1, 'room', 0]]);
  assert.deepEqual(h.model.uris.map((u) => [u.src, u.uri, u.match]), [[0, 'rdp://192.0.2.10', 3], [1, 'https://example.com/login', null]]);
  h.raw.name = 'tampered';
  assert.notEqual(v.raw.get(ID.login).name, 'tampered', 'the handle holds a copy');
  v.lock();
  await assert.rejects(v.beginEdit(ID.login), { code: 'vault.locked' });
});

// ---------- the client of the server ----------
const reply = (status, body) => async () => ({ status, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) });
const putWith = (fetch) => new VaultwardenApi({ baseUrl: 'https://vault.example.com', fetch }).updateCipher('AT', ID.login, { type: 1 });

test('the client of PUT: path, headers and body; every answer has one stable code', async () => {
  let seen;
  const api = new VaultwardenApi({ baseUrl: 'https://vault.example.com', fetch: async (url, init) => { seen = { url, init }; return { status: 200, text: async () => JSON.stringify({ id: ID.login }) }; } });
  assert.deepEqual(await api.updateCipher('AT', ID.login, { type: 1, name: 'x' }), { id: ID.login });
  assert.equal(seen.url, `https://vault.example.com/api/ciphers/${ID.login}`);
  assert.equal(seen.init.method, 'PUT');
  assert.equal(seen.init.headers.Authorization, 'Bearer AT');
  assert.equal(seen.init.headers['Content-Type'], 'application/json');
  assert.deepEqual(JSON.parse(seen.init.body), { type: 1, name: 'x' });
  assert.equal(seen.init.credentials, 'omit');

  const outOfDate = { message: 'The client copy of this cipher is out of date. Resync the client and try again.', errorModel: { message: 'The client copy of this cipher is out of date. Resync the client and try again.', object: 'error' } };
  await assert.rejects(putWith(reply(400, outOfDate)), { code: 'vault.edit_conflict' });
  await assert.rejects(putWith(reply(400, { ErrorModel: { Message: 'The client copy of this cipher is out of date. Resync the client and try again.' } })), { code: 'vault.edit_conflict' });
  await assert.rejects(putWith(reply(400, { message: 'Cipher is not write accessible', errorModel: { message: 'Cipher is not write accessible' } })), { code: 'vault.edit_readonly' });
  await assert.rejects(putWith(reply(400, { message: "Cipher doesn't exist" })), { code: 'vault.edit_missing' });
  await assert.rejects(putWith(reply(400, { message: 'The Name field is required.' })), (e) => e.code === 'vault.edit_rejected' && e.detail === 'The Name field is required.');
  await assert.rejects(putWith(reply(401, {})), { code: 'vault.session_expired' });
  await assert.rejects(putWith(reply(404, '')), { code: 'vault.edit_missing' });
  await assert.rejects(putWith(reply(429, {})), { code: 'vault.rate_limited' });
  await assert.rejects(putWith(reply(502, '')), { code: 'vault.server_error' });
  await assert.rejects(putWith(reply(200, 'not json')), { code: 'vault.bad_response' });
  await assert.rejects(putWith(async () => { throw new TypeError('Failed to fetch'); }), { code: 'vault.network' });
});

// ---------- the session: save, conflict, cache ----------
class FakeStorage {
  constructor() { this.m = new Map(); }
  getItem(k) { return this.m.has(k) ? this.m.get(k) : null; }
  setItem(k, v) { this.m.set(k, String(v)); }
  removeItem(k) { this.m.delete(k); }
}
const newStore = () => { const m = new Map(); return { m, get: async (n) => m.get(n) ?? null, put: async (n, k) => { m.set(n, structuredClone(k)); }, delete: async (n) => { m.delete(n); } }; };
function setup() {
  const server = makeVaultServer({ account: acc, ciphers: fresh() });
  const d = { localStorage: new FakeStorage(), sessionStorage: new FakeStorage(), keyStore: newStore(), cacheStore: newStore(), pinIterations: 1000, hostname: 'remote.example.com', fetch: server.fakeFetch, time: 5_000_000 };
  d.now = () => d.time;
  const page = () => new VaultSession({ baseUrl: 'https://vault.example.com', person: 'person-a', deps: { ...d } });
  return { server, d, page };
}
const signIn = (s) => s.unlock({ email: 'person@example.com', password: acc.password });

test('save: the server gets the PUT with the known revision, the vault, the cache and the next page show the new values', async () => {
  const { server, d, page } = setup();
  const s = page(); await signIn(s);
  const events = [];
  s.on((k) => events.push(k));
  const h = await s.beginEdit(ID.login);
  const e = copy(h.model); e.name = 'Office PC 2'; e.password = 'new-secret'; e.uris[0].uri = 'rdp://192.0.2.99';
  const item = await s.saveEdit(h, e);

  assert.equal(server.state.puts, 1);
  assert.equal(server.state.lastPut.lastKnownRevisionDate, REVISION);
  assert.equal(server.state.lastPut.reprompt, 1); assert.equal(server.state.lastPut.favorite, true); assert.equal(server.state.lastPut.archivedDate, '2026-11-01T00:00:00.000000Z');
  assert.deepEqual(server.state.lastPut.unknownTop, { keep: [1, 2, 3] }, 'unknown properties of the original are sent along');
  assert.equal(item.name, 'Office PC 2'); assert.equal(item.login.password, 'new-secret');
  assert.notEqual(item.revisionDate, REVISION, 'the revision of the server\'s answer');
  assert.equal(s.items.find((i) => i.id === ID.login).login.uris[0].uri, 'rdp://192.0.2.99');
  assert.equal(s.items.filter((i) => i.id === ID.login).length, 1);
  assert.deepEqual(s.items.map((i) => i.name), [...s.items.map((i) => i.name)].sort((a, b) => a.localeCompare(b)));
  assert.ok(events.includes('items'));
  assert.equal(server.state.syncs, 1, 'no new sync was needed');
  const cached = d.cacheStore.m.get('sync');
  assert.equal(cached.ciphers.find((c) => c.id === ID.login).revisionDate, item.revisionDate);
  assert.equal(cached.ciphers.length, 4);
  assert.equal(cached.at, 5_000_000 - 0, 'the time of the last sync stays');
  // what the server stores is readable by an independent side
  const stored = server.state.ciphers.find((c) => c.id === ID.login);
  assert.equal(withUserKey(stored.login.password), 'new-secret');
  assert.equal(withUserKey(stored.passwordHistory[0].password), 'old-secret');
  // a new page loads the cache and shows the saved values
  const p2 = page(); assert.equal(await p2.init(), true);
  assert.equal(p2.items.find((i) => i.id === ID.login).name, 'Office PC 2');
  // a second edit uses the new revision and is accepted
  const h2 = await p2.beginEdit(ID.login);
  assert.equal(h2.raw.revisionDate, item.revisionDate);
  const e2 = copy(h2.model); e2.notes = 'again';
  assert.equal((await p2.saveEdit(h2, e2)).notes, 'again');
  assert.equal(server.state.puts, 2);
});

test('a change made elsewhere in the meantime: the server refuses, the person gets vault.edit_conflict, nothing is overwritten', async () => {
  const { server, page } = setup();
  const s = page(); await signIn(s);
  const h = await s.beginEdit(ID.login);
  server.changeElsewhere(ID.login);                               // another device saved this item
  // a background sync brings the new state, but the edit still goes out with the revision it began with
  await s.sync();
  const e = copy(h.model); e.name = 'mine';
  await assert.rejects(s.saveEdit(h, e), { code: 'vault.edit_conflict' });
  assert.equal(server.state.ciphers.find((c) => c.id === ID.login).name, FIXED[0].name, 'the server copy is unchanged');
  assert.equal(s.items.find((i) => i.id === ID.login).name, 'Office PC');
  // after a reload the edit goes through
  const h2 = await s.beginEdit(ID.login);
  const e2 = copy(h2.model); e2.name = 'mine';
  assert.equal((await s.saveEdit(h2, e2)).name, 'mine');
});

test('self-check failure: nothing is sent', async () => {
  const { server, d } = setup();
  const real = globalThis.crypto;
  const bad = { getRandomValues: (a) => real.getRandomValues(a), subtle: new Proxy(real.subtle, { get: (t, p) => (p === 'encrypt' ? (alg, k, data) => { const x = new Uint8Array(data); x[0] ^= 1; return t.encrypt(alg, k, x); } : t[p].bind(t)) }) };
  const s = new VaultSession({ baseUrl: 'https://vault.example.com', person: 'person-a', deps: { ...d } });
  await signIn(s);
  s.deps.crypto = bad;                                            // from now on the encryption is wrong, reading is not touched
  const h = await s.beginEdit(ID.login);
  const e = copy(h.model); e.password = 'x-y-z';
  await assert.rejects(s.saveEdit(h, e), { code: 'vault.edit_selfcheck' });
  assert.equal(server.state.puts, 0);
});

test('the server\'s other refusals reach the caller with their codes; a lost access token is renewed once', async () => {
  const { server, d, page } = setup();
  const s = page(); await signIn(s);
  const h = await s.beginEdit(ID.login);
  const e = copy(h.model); e.name = 'a';
  server.state.putStatus = { status: 400, message: 'Cipher is not write accessible' };
  await assert.rejects(s.saveEdit(h, e), { code: 'vault.edit_readonly' });
  server.state.putStatus = null;
  server.state.accessTokens.clear();                              // the access token is no longer known to the server
  assert.equal((await s.saveEdit(h, e)).name, 'a');
  assert.equal(server.state.refreshes, 1);
});

test('locked: no edit', async () => {
  const { page } = setup();
  const s = page(); await signIn(s);
  const h = await s.beginEdit(ID.login);
  s.lockNow();
  await assert.rejects(s.saveEdit(h, copy(h.model)), { code: 'vault.locked' });
  await assert.rejects(s.beginEdit(ID.login), { code: 'vault.locked' });
});

test('an answer that cannot be read is replaced by a new sync', async () => {
  const { server, page } = setup();
  const s = page(); await signIn(s);
  const real = server.handle;
  const h = await s.beginEdit(ID.login);
  const e = copy(h.model); e.name = 'z';
  s.deps.fetch = async (url, init) => {
    const r = await server.fakeFetch(url, init);
    if (init?.method === 'PUT') return { status: 200, text: async () => JSON.stringify({ id: 'other' }) };
    return r;
  };
  const api = s.api; api.fetch = s.deps.fetch;
  const item = await s.saveEdit(h, e);
  assert.equal(item.name, 'z');
  assert.equal(server.state.syncs, 2);
  void real;
});
