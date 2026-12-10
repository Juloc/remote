import test from 'node:test';
import assert from 'node:assert/strict';
import { VaultwardenApi, normalizeBaseUrl, newDeviceId } from '../../../src/Remote/Pages/Vault/api.js';

/** A fake fetch: answers by a table of "METHOD path" and records what it was asked. */
function fake(routes) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    calls.push({ url, ...init });
    const u = new URL(url);
    const r = routes[`${init.method ?? 'GET'} ${u.pathname}`];
    if (!r) return { status: 404, text: async () => '' };
    const out = typeof r === 'function' ? r(init, calls.length) : r;
    if (out instanceof Error) throw out;
    return { status: out.status ?? 200, text: async () => (out.raw ?? JSON.stringify(out.body ?? {})) };
  };
  return { fetch, calls };
}
const api = (routes) => { const f = fake(routes); return { a: new VaultwardenApi({ baseUrl: 'https://vault.example.com/', fetch: f.fetch, deviceName: 'Remote test' }), calls: f.calls }; };

test('base url: origin and path kept, slash and credentials handled, other schemes refused', () => {
  assert.equal(normalizeBaseUrl(' https://vault.example.com/ '), 'https://vault.example.com');
  assert.equal(normalizeBaseUrl('http://192.0.2.10:8080/vw/'), 'http://192.0.2.10:8080/vw');
  for (const bad of ['', 'vault.example.com', 'ftp://x.example.com', 'https://u:p@x.example.com', 'javascript:alert(1)']) {
    assert.throws(() => normalizeBaseUrl(bad), { code: 'vault.base_url' });
  }
});

test('prelogin: posts the lower-cased email as JSON and returns the kdf values', async () => {
  const { a, calls } = api({ 'POST /identity/accounts/prelogin': { body: { kdf: 1, kdfIterations: 3, kdfMemory: 64, kdfParallelism: 4 } } });
  const r = await a.prelogin('  Person@Example.com ');
  assert.equal(r.kdf, 1);
  assert.equal(calls[0].url, 'https://vault.example.com/identity/accounts/prelogin');
  assert.deepEqual(JSON.parse(calls[0].body), { email: 'person@example.com' });
  assert.equal(calls[0].credentials, 'omit');
});

test('login: form fields and headers as the Bitwarden web client sends them; success returns tokens and Key', async () => {
  const { a, calls } = api({ 'POST /identity/connect/token': { body: { access_token: 'AT', refresh_token: 'RT', expires_in: 3600, token_type: 'Bearer', Key: '2.a|b|c', PrivateKey: null, Kdf: 0, KdfIterations: 600000 } } });
  const r = await a.login({ email: 'Person@Example.com', hash: 'HASH==', deviceId: 'dev-1' });
  assert.deepEqual({ ...r, kdf: undefined }, { status: 'ok', accessToken: 'AT', refreshToken: 'RT', expiresIn: 3600, key: '2.a|b|c', privateKey: null, twoFactorToken: null, kdf: undefined });
  assert.equal(r.kdf.kdfIterations, 600000);
  const c = calls[0];
  assert.match(c.headers['Content-Type'], /^application\/x-www-form-urlencoded/);
  assert.equal(c.headers['Auth-Email'], Buffer.from('person@example.com').toString('base64url'));
  const f = new URLSearchParams(c.body);
  assert.deepEqual(Object.fromEntries(f), {
    grant_type: 'password', username: 'person@example.com', password: 'HASH==', scope: 'api offline_access', client_id: 'web',
    deviceType: '9', deviceIdentifier: 'dev-1', deviceName: 'Remote test',
  });
});

test('login: a 2FA demand (Vaultwarden shape) is a typed result, not an error; then the retry carries the code', async () => {
  const twoFactorBody = { error: 'invalid_grant', error_description: 'Two factor required.', TwoFactorProviders: ['0', '1'], TwoFactorProviders2: { 0: null, 1: { Email: 'p***@example.com' } }, MasterPasswordPolicy: {} };
  const { a, calls } = api({
    'POST /identity/connect/token': (init) => (new URLSearchParams(init.body).has('twoFactorToken')
      ? { body: { access_token: 'AT', refresh_token: 'RT', expires_in: 3600, Key: '2.k|k|k', TwoFactorToken: 'REMEMBER' } }
      : { status: 400, body: twoFactorBody }),
  });
  const first = await a.login({ email: 'p@example.com', hash: 'H', deviceId: 'd' });
  assert.equal(first.status, 'two_factor');
  assert.equal(first.code, 'vault.two_factor_needed');
  assert.deepEqual(first.providers, [0, 1]);
  assert.deepEqual(first.providerData[1], { Email: 'p***@example.com' });
  const second = await a.login({ email: 'p@example.com', hash: 'H', deviceId: 'd', twoFactor: { provider: 0, token: '123456', remember: true } });
  assert.equal(second.status, 'ok');
  assert.equal(second.twoFactorToken, 'REMEMBER');
  const f = new URLSearchParams(calls[1].body);
  assert.equal(f.get('twoFactorToken'), '123456');
  assert.equal(f.get('twoFactorProvider'), '0');
  assert.equal(f.get('twoFactorRemember'), '1');
});

test('login: wrong password, wrong 2FA code, rate limit, server error, network, garbage', async () => {
  const wrong = { error: 'invalid_grant', error_description: 'invalid_username_or_password', ErrorModel: { Message: 'Username or password is incorrect. Try again', Object: 'error' } };
  const bad = { email: 'p@example.com', hash: 'H', deviceId: 'd' };
  await assert.rejects(api({ 'POST /identity/connect/token': { status: 400, body: wrong } }).a.login(bad), { code: 'vault.login_failed' });
  await assert.rejects(api({ 'POST /identity/connect/token': { status: 400, body: { ErrorModel: { Message: 'Invalid TOTP code!' } } } }).a.login({ ...bad, twoFactor: { token: '1' } }), { code: 'vault.two_factor_failed' });
  await assert.rejects(api({ 'POST /identity/connect/token': { status: 429, body: {} } }).a.login(bad), { code: 'vault.rate_limited' });
  await assert.rejects(api({ 'POST /identity/connect/token': { status: 502, raw: '<html>' } }).a.login(bad), { code: 'vault.server_error' });
  await assert.rejects(api({ 'POST /identity/connect/token': new TypeError('Failed to fetch') }).a.login(bad), { code: 'vault.network' });
  await assert.rejects(api({ 'POST /identity/connect/token': { status: 200, raw: 'not json' } }).a.login(bad), { code: 'vault.bad_response' });
});

test('refresh: sends the refresh token; a refused token means the session is over', async () => {
  const { a, calls } = api({ 'POST /identity/connect/token': { body: { access_token: 'AT2', refresh_token: 'RT2', expires_in: 7200 } } });
  assert.deepEqual(await a.refresh('RT'), { accessToken: 'AT2', refreshToken: 'RT2', expiresIn: 7200 });
  assert.deepEqual(Object.fromEntries(new URLSearchParams(calls[0].body)), { grant_type: 'refresh_token', client_id: 'web', refresh_token: 'RT' });
  await assert.rejects(api({ 'POST /identity/connect/token': { status: 400, body: { error: 'invalid_grant' } } }).a.refresh('x'), { code: 'vault.session_expired' });
});

test('sync: bearer token, the profile key and the ciphers', async () => {
  const { a, calls } = api({ 'GET /api/sync': { body: { object: 'sync', profile: { key: '2.k|k|k', object: 'profile' }, ciphers: [{ id: '1' }, { id: '2' }], folders: [] } } });
  const r = await a.sync('AT');
  assert.equal(r.key, '2.k|k|k');
  assert.equal(r.ciphers.length, 2);
  assert.equal(calls[0].headers.Authorization, 'Bearer AT');
  assert.equal(calls[0].method, 'GET');
  await assert.rejects(api({ 'GET /api/sync': { status: 401 } }).a.sync('x'), { code: 'vault.session_expired' });
});

test('device id is a uuid', () => {
  assert.match(newDeviceId(), /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});
