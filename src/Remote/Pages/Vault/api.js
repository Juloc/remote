/**
 * Vault: der Client fuer den Vaultwarden-Server (Bitwarden-API). Der Browser spricht direkt mit ihm
 * (Entscheidung 8); `fetch` ist die globale oder kommt als `fetch` herein. Kein DOM.
 *
 * Gegen den Quelltext von dani-garcia/vaultwarden geprueft (src/api/identity.rs, core/accounts.rs,
 * core/ciphers.rs): Pfade, Formularfelder, die 2FA-Antwort, die Felder von prelogin, Login-Antwort und sync.
 * Angenommen, nicht gegen einen laufenden Server geprueft: Auth-Email (Vaultwarden liest es nicht, der
 * Bitwarden-Server schon), CORS, die genauen Texte der Fehlermeldungen.
 *
 * Fehler sind `VaultError` mit stabilem Code: vault.network, vault.bad_response, vault.base_url,
 * vault.login_failed, vault.two_factor_failed, vault.rate_limited, vault.session_expired, vault.server_error.
 * Eine verlangte Zwei-Faktor-Pruefung ist kein Fehler, sondern das Ergebnis {status: 'two_factor', ...}.
 */
import { VaultError, utf8, b64url } from './encstring.js';

// Bitwarden DeviceType: 9 = Chrome-Browser (so meldet sich auch der Web-Tresor); 2 = Chrome-Erweiterung.
export const DEVICE_CHROME_BROWSER = 9;
export const DEVICE_CHROME_EXTENSION = 2;

/** Zwei-Faktor-Anbieter wie in Bitwarden (TwoFactorProviderType). */
export const TWO_FACTOR = { authenticator: 0, email: 1, duo: 2, yubikey: 3, webauthn: 7, recoveryCode: 8 };

export function normalizeBaseUrl(url) {
  let u;
  try { u = new URL(String(url).trim()); } catch { throw new VaultError('vault.base_url'); }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new VaultError('vault.base_url');
  if (u.username || u.password) throw new VaultError('vault.base_url');
  return u.origin + u.pathname.replace(/\/+$/, '');
}

const pickKey = (o, ...names) => { for (const n of names) if (o && o[n] !== undefined) return o[n]; return undefined; };

export class VaultwardenApi {
  /** @param {{baseUrl: string, fetch?: Function, deviceType?: number, deviceName?: string}} opts */
  constructor({ baseUrl, fetch, deviceType = DEVICE_CHROME_BROWSER, deviceName = 'Remote' }) {
    this.base = normalizeBaseUrl(baseUrl);
    this.fetch = fetch ?? globalThis.fetch?.bind(globalThis);
    this.deviceType = deviceType;
    this.deviceName = deviceName;
  }

  async #request(path, init) {
    if (!this.fetch) throw new VaultError('vault.network', 'no fetch');
    let res;
    try {
      res = await this.fetch(this.base + path, { credentials: 'omit', cache: 'no-store', ...init });
    } catch (e) {
      throw new VaultError('vault.network', String(e?.message ?? e));
    }
    let body = null;
    const text = await res.text().catch(() => '');
    if (text) { try { body = JSON.parse(text); } catch { body = null; } }
    return { res, status: res.status, body };
  }

  /** POST /identity/accounts/prelogin {email} -> die KDF-Werte des Kontos (auch fuer unbekannte E-Mails, Vaultwarden erfindet sie). */
  async prelogin(email) {
    const { status, body } = await this.#request('/identity/accounts/prelogin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ email: String(email).trim().toLowerCase() }),
    });
    if (status === 429) throw new VaultError('vault.rate_limited');
    if (status >= 500) throw new VaultError('vault.server_error', String(status));
    if (status !== 200 || !body || typeof body !== 'object') throw new VaultError('vault.bad_response', `prelogin ${status}`);
    return body;
  }

  /**
   * POST /identity/connect/token (grant_type=password). `hash` ist der Login-Hash aus kdf.js.
   * twoFactor: {provider, token, remember} fuer den zweiten Versuch.
   * Ergebnis: {status:'ok', accessToken, refreshToken, expiresIn, key, privateKey, kdf} oder
   * {status:'two_factor', code:'vault.two_factor_needed', providers:[0,...], providerData:{...}}.
   */
  async login({ email, hash, deviceId, twoFactor }) {
    const form = new URLSearchParams({
      grant_type: 'password',
      username: String(email).trim().toLowerCase(),
      password: hash,
      scope: 'api offline_access',
      client_id: 'web',
      deviceType: String(this.deviceType),
      deviceIdentifier: deviceId,
      deviceName: this.deviceName,
    });
    if (twoFactor) {
      form.set('twoFactorToken', String(twoFactor.token));
      form.set('twoFactorProvider', String(twoFactor.provider ?? TWO_FACTOR.authenticator));
      form.set('twoFactorRemember', twoFactor.remember ? '1' : '0');
    }
    const { status, body } = await this.#request('/identity/connect/token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=utf-8',
        Accept: 'application/json',
        'Auth-Email': b64url(utf8(String(email).trim().toLowerCase())),
      },
      body: form.toString(),
    });
    if (status === 200 && body?.access_token) {
      return {
        status: 'ok',
        accessToken: body.access_token,
        refreshToken: body.refresh_token ?? null,
        expiresIn: body.expires_in ?? null,
        key: pickKey(body, 'Key', 'key') ?? null,
        privateKey: pickKey(body, 'PrivateKey', 'privateKey') ?? null,
        twoFactorToken: pickKey(body, 'TwoFactorToken') ?? null,
        kdf: {
          kdf: pickKey(body, 'Kdf', 'kdf'), kdfIterations: pickKey(body, 'KdfIterations', 'kdfIterations'),
          kdfMemory: pickKey(body, 'KdfMemory', 'kdfMemory'), kdfParallelism: pickKey(body, 'KdfParallelism', 'kdfParallelism'),
        },
      };
    }
    if (status === 400 && body) {
      const providers = pickKey(body, 'TwoFactorProviders', 'twoFactorProviders');
      const providers2 = pickKey(body, 'TwoFactorProviders2', 'twoFactorProviders2');
      if (providers !== undefined || providers2 !== undefined) {
        const list = (Array.isArray(providers) ? providers : Object.keys(providers2 ?? {})).map(Number).filter(Number.isInteger);
        // Gleiche Antwort, wenn der Code schon gesendet wurde und falsch war? Vaultwarden antwortet dann mit
        // ErrorModel ("Invalid TOTP code"), nicht mit dieser Liste; die Liste heisst also immer "Code fehlt".
        return { status: 'two_factor', code: 'vault.two_factor_needed', providers: list, providerData: providers2 ?? {} };
      }
      throw new VaultError(twoFactor ? 'vault.two_factor_failed' : 'vault.login_failed', errorText(body));
    }
    if (status === 401 || status === 403) throw new VaultError('vault.login_failed', errorText(body));
    if (status === 429) throw new VaultError('vault.rate_limited');
    if (status >= 500) throw new VaultError('vault.server_error', String(status));
    throw new VaultError('vault.bad_response', `login ${status}`);
  }

  /** POST /identity/connect/token (grant_type=refresh_token) -> {accessToken, refreshToken, expiresIn}. */
  async refresh(refreshToken) {
    const form = new URLSearchParams({ grant_type: 'refresh_token', client_id: 'web', refresh_token: refreshToken });
    const { status, body } = await this.#request('/identity/connect/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=utf-8', Accept: 'application/json' },
      body: form.toString(),
    });
    if (status === 200 && body?.access_token) {
      return { accessToken: body.access_token, refreshToken: body.refresh_token ?? refreshToken, expiresIn: body.expires_in ?? null };
    }
    if (status === 400 || status === 401 || status === 403) throw new VaultError('vault.session_expired');
    if (status === 429) throw new VaultError('vault.rate_limited');
    if (status >= 500) throw new VaultError('vault.server_error', String(status));
    throw new VaultError('vault.bad_response', `refresh ${status}`);
  }

  /** GET /api/sync -> {key, ciphers, folders, raw}; `key` ist der verschluesselte Kontoschluessel aus dem Profil. */
  async sync(accessToken) {
    const { status, body } = await this.#request('/api/sync?excludeDomains=true', {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' },
    });
    if (status === 401) throw new VaultError('vault.session_expired');
    if (status === 429) throw new VaultError('vault.rate_limited');
    if (status >= 500) throw new VaultError('vault.server_error', String(status));
    if (status !== 200 || !body || typeof body !== 'object') throw new VaultError('vault.bad_response', `sync ${status}`);
    const profile = pickKey(body, 'profile', 'Profile') ?? {};
    return {
      key: pickKey(profile, 'key', 'Key') ?? null,
      ciphers: pickKey(body, 'ciphers', 'Ciphers') ?? [],
      folders: pickKey(body, 'folders', 'Folders') ?? [],
      raw: body,
    };
  }

  /**
   * PUT /api/ciphers/{id} (Schritt 5): ein Eintrag wird ersetzt; `cipher` ist die Anfrage von vault-edit.js. Antwort: der Eintrag, wie der Server ihn jetzt
   * hat (dieselbe Form wie in sync). Ein Eintrag, der unterdessen woanders geaendert wurde (`lastKnownRevisionDate`), ist `vault.edit_conflict`.
   * Vaultwarden meldet das als 400 mit "The client copy of this cipher is out of date. Resync the client and try again." (der Bitwarden-Server gleich).
   * Die Fehler: vault.session_expired (401), vault.edit_readonly (403 und "not write accessible"), vault.edit_missing (404 und "doesn't exist"),
   * vault.edit_rejected (jede andere Ablehnung, die Meldung im Detail), vault.rate_limited, vault.server_error, vault.network.
   */
  async updateCipher(accessToken, id, cipher) {
    const { status, body } = await this.#request('/api/ciphers/' + encodeURIComponent(id), {
      method: 'PUT',
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(cipher),
    });
    if (status === 200 && body && typeof body === 'object') return body;
    const message = errorText(body);
    if (status === 401) throw new VaultError('vault.session_expired');
    if (status === 429) throw new VaultError('vault.rate_limited');
    if (status >= 500) throw new VaultError('vault.server_error', String(status));
    if (/out of date/i.test(message)) throw new VaultError('vault.edit_conflict', message);
    if (status === 403 || /not write accessible/i.test(message)) throw new VaultError('vault.edit_readonly', message);
    if (status === 404 || /doesn't exist/i.test(message)) throw new VaultError('vault.edit_missing', message);
    if (status === 400 || status === 422) throw new VaultError('vault.edit_rejected', message);
    throw new VaultError('vault.bad_response', `update ${status}`);
  }
}

/** Die Meldung des Servers, soweit eine da ist (kommt nur ins Detail, nie in einen Text fuer Personen). */
function errorText(body) {
  const m = pickKey(body, 'ErrorModel', 'errorModel');
  return String(m?.Message ?? m?.message ?? body?.message ?? body?.Message ?? body?.error_description ?? body?.error ?? '').slice(0, 200);
}

/** Eine zufaellige Geraete-Kennung (UUID v4) fuer `deviceIdentifier`; der Aufrufer merkt sie sich pro Browser. */
export function newDeviceId(deps) {
  const c = deps?.crypto ?? globalThis.crypto;
  return c.randomUUID();
}
