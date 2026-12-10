// A Vaultwarden in memory for the tests and for the look at the interface (dev only: not part of the image). It answers prelogin, token (password and
// refresh_token, with an optional second step) and sync, built with the helpers of this folder (node:crypto only). `handle` takes a plain request and
// returns `{ status, body }`; `fakeFetch` wraps it as the global fetch; dev/vault-dev-server.mjs serves it over https.
import { randomBytes } from 'node:crypto';

export function makeVaultServer({ account, ciphers = [], twoFactorCode = null } = {}) {
  const state = { logins: 0, refreshes: 0, syncs: 0, preloginCalls: 0, puts: 0, lastPut: null, putStatus: null, clock: 0, ciphers, refreshTokens: new Set(), accessTokens: new Set(), badRefresh: false, down: false };
  // the server's own clock for revision dates: every change moves it on by 5 seconds
  const tick = () => new Date(Date.parse('2026-12-02T08:00:00.000Z') + (++state.clock) * 5000).toISOString().replace('.000Z', '.000000Z');
  const issue = () => {
    const access = 'at-' + randomBytes(8).toString('hex');
    const refresh = 'rt-' + randomBytes(8).toString('hex');
    state.accessTokens.add(access);
    state.refreshTokens.add(refresh);
    return { access_token: access, refresh_token: refresh, expires_in: 3600, token_type: 'Bearer', Key: account.key, PrivateKey: null, Kdf: 0, KdfIterations: account.iterations };
  };
  // both spellings: the identity answers use ErrorModel/Message, the API answers of Vaultwarden use message and errorModel.message
  const err = (status, message) => ({ status, body: { message, errorModel: { message, object: 'error' }, ErrorModel: { Message: message }, error: 'invalid_grant', error_description: message } });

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
    const put = method === 'PUT' && /^\/api\/ciphers\/([^/]+)$/.exec(pathname);
    if (put) return handlePut(put[1], headers, body);
    return { status: 404, body: {} };
  }

  // PUT /api/ciphers/{id} as Vaultwarden does it (src/api/core/ciphers.rs): name required, the data of the type required, the revision of the client
  // copy more than 1 second behind the server's is refused with the message of Vaultwarden, unknown properties are ignored, the answer is the cipher.
  function handlePut(id, headers, text) {
    const auth = headers.authorization ?? headers.Authorization ?? '';
    if (!state.accessTokens.has(auth.replace(/^Bearer /, ''))) return { status: 401, body: {} };
    if (state.putStatus) return err(state.putStatus.status, state.putStatus.message);
    const at = state.ciphers.findIndex((c) => c.id === id);
    if (at < 0) return err(400, "Cipher doesn't exist");
    const old = state.ciphers[at];
    let d;
    try { d = JSON.parse(text); } catch { return err(400, 'bad json'); }
    state.puts++; state.lastPut = d;
    if (typeof d.name !== 'string' || d.name.trim() === '') return err(400, 'The Name field is required.');
    const typeData = { 1: 'login', 2: 'secureNote' }[d.type];
    if (!typeData || !d[typeData]) return err(400, 'Data missing');
    if (d.lastKnownRevisionDate && Date.parse(old.revisionDate) - Date.parse(d.lastKnownRevisionDate) > 1000) {
      return err(400, 'The client copy of this cipher is out of date. Resync the client and try again.');
    }
    // like set_cipher_content: what the request holds replaces what was; archivedDate missing = taken out of the archive
    const next = {
      ...old, name: d.name, notes: d.notes ?? null, fields: d.fields ?? null, passwordHistory: d.passwordHistory ?? null, key: d.key ?? null,
      reprompt: d.reprompt ?? 0, folderId: d.folderId ?? null, favorite: !!d.favorite, archivedDate: d.archivedDate ?? null, [typeData]: d[typeData], revisionDate: tick(),
    };
    state.ciphers[at] = next;
    return { status: 200, body: next };
  }

  /** A change made somewhere else: the cipher's revision date moves on (and, with `name`, its name is replaced). */
  const changeElsewhere = (id, patch = {}) => {
    const c = state.ciphers.find((x) => x.id === id);
    Object.assign(c, patch, { revisionDate: tick() });
    return c;
  };

  const fakeFetch = async (url, init = {}) => {
    const u = new URL(url);
    const headers = Object.fromEntries(Object.entries(init.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v]));
    const r = handle({ method: init.method ?? 'GET', pathname: u.pathname, headers, body: init.body ?? '' });
    return { status: r.status, text: async () => JSON.stringify(r.body) };
  };
  return { state, handle, fakeFetch, changeElsewhere };
}
