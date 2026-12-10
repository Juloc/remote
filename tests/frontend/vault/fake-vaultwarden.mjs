// A Vaultwarden in memory for the tests and for the look at the interface (dev only: not part of the image). It answers prelogin, token (password and
// refresh_token, with an optional second step) and sync, built with the helpers of this folder (node:crypto only). `handle` takes a plain request and
// returns `{ status, body }`; `fakeFetch` wraps it as the global fetch; dev/vault-dev-server.mjs serves it over https.
import { randomBytes } from 'node:crypto';

export function makeVaultServer({ account, ciphers = [], twoFactorCode = null } = {}) {
  const state = { logins: 0, refreshes: 0, syncs: 0, preloginCalls: 0, ciphers, refreshTokens: new Set(), accessTokens: new Set(), badRefresh: false, down: false };
  const issue = () => {
    const access = 'at-' + randomBytes(8).toString('hex');
    const refresh = 'rt-' + randomBytes(8).toString('hex');
    state.accessTokens.add(access);
    state.refreshTokens.add(refresh);
    return { access_token: access, refresh_token: refresh, expires_in: 3600, token_type: 'Bearer', Key: account.key, PrivateKey: null, Kdf: 0, KdfIterations: account.iterations };
  };
  const err = (status, message) => ({ status, body: { ErrorModel: { Message: message }, error: 'invalid_grant', error_description: message } });

  function handle({ method, pathname, headers = {}, body = '' }) {
    if (state.down) return { status: 503, body: {} };
    if (method === 'POST' && pathname === '/identity/accounts/prelogin') {
      state.preloginCalls++;
      return { status: 200, body: { kdf: 0, kdfIterations: account.iterations } };
    }
    if (method === 'POST' && pathname === '/identity/connect/token') {
      const f = new URLSearchParams(body);
      if (f.get('grant_type') === 'refresh_token') {
        state.refreshes++;
        const t = f.get('refresh_token');
        if (state.badRefresh || !state.refreshTokens.has(t)) return err(400, 'Invalid refresh token');
        state.refreshTokens.delete(t);
        return { status: 200, body: issue() };
      }
      if (f.get('username') !== account.email.trim().toLowerCase() || f.get('password') !== account.hash) return err(400, 'Username or password is incorrect. Try again.');
      if (twoFactorCode) {
        if (!f.get('twoFactorToken')) return { status: 400, body: { error: 'invalid_grant', TwoFactorProviders: [0], TwoFactorProviders2: { 0: null } } };
        if (f.get('twoFactorToken') !== twoFactorCode) return err(400, 'Invalid TOTP code!');
      }
      state.logins++;
      return { status: 200, body: issue() };
    }
    if (method === 'GET' && pathname === '/api/sync') {
      const auth = headers.authorization ?? headers.Authorization ?? '';
      if (!state.accessTokens.has(auth.replace(/^Bearer /, ''))) return { status: 401, body: {} };
      state.syncs++;
      return { status: 200, body: { Profile: { Key: account.key }, Ciphers: state.ciphers, Folders: [] } };
    }
    return { status: 404, body: {} };
  }

  const fakeFetch = async (url, init = {}) => {
    const u = new URL(url);
    const headers = Object.fromEntries(Object.entries(init.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v]));
    const r = handle({ method: init.method ?? 'GET', pathname: u.pathname, headers, body: init.body ?? '' });
    return { status: r.status, text: async () => JSON.stringify(r.body) };
  };
  return { state, handle, fakeFetch };
}
