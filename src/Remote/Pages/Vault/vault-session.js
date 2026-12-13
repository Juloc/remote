/**
 * Vault: die Sitzung einer Seite mit dem Tresor (Schritt 3). Kein DOM. Verbindet die Bausteine: Anmelden bei Vaultwarden (api.js), Schluessel (kdf.js),
 * Entsperren und Sperren (lock.js: Master-Passwort, PIN, Fingerabdruck), Eintraege (vault.js) und die Treffer (match.js). Damit der Tresor eine volle
 * Seitenladung ueberlebt (Entscheidung 11):
 *  - der Kontoschluessel bleibt verpackt in der Sitzung von lock.js (Entscheidung 9);
 *  - das Auffrisch-Token von Vaultwarden liegt mit dem Geraeteschluessel verpackt in `remote.vault.token` (localStorage); es ueberlebt das Sperren,
 *    wie bei Bitwarden (es holt nur verschluesselte Daten), und verschwindet mit "Dieses Geraet vergessen", bei einem anderen Konto oder wenn
 *    Vaultwarden es ablehnt;
 *  - die verschluesselte Antwort von sync (`ciphers`, so wie der Server sie liefert, also schon verschluesselt) liegt in IndexedDB (`remote-vault-cache`);
 *    eine Seite zeigt sie sofort und holt im Hintergrund neu, wenn sie aelter als 5 Minuten ist.
 * Beim Sperren bleibt nichts Entschluesseltes im Speicher; PIN und Fingerabdruck oeffnen aus dem Zwischenspeicher.
 * Das Master-Passwort verlaesst den Browser nie und wird nicht gespeichert; fuer den zweiten Schritt der Anmeldung in zwei Schritten (Vaultwarden fragt
 * nach dem Code) bleiben Master-Key und Hash kurz im Speicher (hoechstens 5 Minuten), damit Argon2 nicht noch einmal laeuft.
 * Stabile Fehlercodes `vault.*` (VaultError).
 */
import { VaultError, utf8, fromUtf8 } from './encstring.js';
import { Vault } from './vault.js';
import { VaultLock, KEY_SESSION, KEY_PIN } from './lock.js';
import { VaultwardenApi, newDeviceId, TWO_FACTOR } from './api.js';
import { kdfParams, deriveMasterKey, masterPasswordHash, normalizeEmail, normalizeOrigin } from './kdf.js';
import { idbKeyStore } from './devicekey.js';
import { matchItems } from './match.js';
import { totpNow } from './totp.js';
import { buildEditRequest, selfCheck } from './vault-edit.js';

export const KEY_EMAIL = 'remote.vault.email';
export const KEY_TOKEN = 'remote.vault.token';
export const KEY_DEVICE_ID = 'remote.vault.deviceid';
export const SYNC_MAX_AGE_MS = 5 * 60 * 1000;
const PENDING_MS = 5 * 60 * 1000;
const CACHE_NAME = 'sync';

const readJson = (storage, key) => { try { const t = storage?.getItem(key); return t ? JSON.parse(t) : null; } catch { return null; } };

export class VaultSession {
  /** @param {{baseUrl?: string, person?: string, deps?: object}} opts `deps`: wie bei VaultLock, dazu `fetch` und `cacheStore` ({get, put, delete}). */
  constructor({ baseUrl, person = '', deps = {} } = {}) {
    this.deps = deps;
    this.person = String(person || '');           // the id of the person signed in to Remote (not secret): the vault belongs to that person on this browser
    this.baseUrl = baseUrl;
    this.vault = new Vault(deps);
    this.lock = new VaultLock(this.vault, deps);
    this.listeners = new Set();
    this.syncedAt = null;
    this.lastError = null;
    this.#access = null;
    this.#pending = null;
    this.#syncing = null;
  }

  #access; #pending; #syncing; #api = null;

  get #local() { return this.deps.localStorage ?? globalThis.localStorage; }
  #now() { return this.deps.now ? this.deps.now() : Date.now(); }
  get #cache() { return this.deps.cacheStore ?? (this.deps.cacheStore = idbKeyStore({ dbName: 'remote-vault-cache', storeName: 'sync' })); }
  get api() {
    if (!this.#api) {
      if (!this.baseUrl) throw new VaultError('vault.base_url');
      this.#api = new VaultwardenApi({ baseUrl: this.baseUrl, fetch: this.deps.fetch });
    }
    return this.#api;
  }

  /** The remembered e-mail of THIS person; one remembered for another person (or by an older version, without a person) is not shown (see #dropForeign). */
  get email() {
    if (!this.person) return '';                  // no person named by the page: the vault stays closed (init and unlock refuse with vault.person_missing)
    const r = readJson(this.#local, KEY_EMAIL);
    return r && r.v === 1 && r.person === this.person && typeof r.email === 'string' ? r.email : '';
  }

  /** What the browser keeps for another person (or from before the vault was bound to the person) goes: keys, token, cache, e-mail. The person's own vault is untouched. */
  async #dropForeign() {
    if (!this.person) return;
    if (this.#local.getItem(KEY_EMAIL) === null || this.email !== '') return;
    await this.forgetDevice();
  }
  get unlocked() { return this.vault.unlocked; }
  get items() { return this.vault.items; }
  get skipped() { return this.vault.skipped; }

  /** Bei Aenderungen melden: `fn(art)` mit 'unlocked', 'locked' oder 'items'. Rueckgabe: Abmelden. */
  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  #emit(kind) { for (const fn of [...this.listeners]) { try { fn(kind); } catch { /* ein Hoerer darf die Sitzung nicht stoeren */ } } }

  // --- Start ---------------------------------------------------------------------------------------------------
  /**
   * Beim Laden einer Seite: das gemerkte Konto binden und eine offene Sitzung wieder aufnehmen. Rueckgabe: true, wenn der Tresor danach offen ist.
   * Kann er nicht geoeffnet werden (nichts im Zwischenspeicher und keine Anmeldung bei Vaultwarden moeglich), bleibt er gesperrt und `lastError` sagt warum.
   */
  async init({ background = true } = {}) {
    if (!this.person) { this.lastError = new VaultError('vault.person_missing'); return false; }      // fail closed: no signed-in person, no vault
    await this.#dropForeign();
    const email = this.email;
    if (!email) return false;
    let origin;
    try { origin = normalizeOrigin(this.baseUrl); } catch (e) { this.lastError = e; return false; }
    await this.lock.useAccount(email, origin, this.person);
    const token = readJson(this.#local, KEY_TOKEN);
    if (token && token.acct !== this.lock.acct) this.#local.removeItem(KEY_TOKEN);         // a token of another account or server is no use here
    if (!(await this.lock.resume())) return false;
    try { await this.#open({ background }); } catch (e) { this.lastError = e; this.#wipeMemory(); return false; }
    this.#emit('unlocked');
    return true;
  }

  /** Nach dem Entsperren: Eintraege aus dem Zwischenspeicher, und wenn er fehlt oder alt ist, von Vaultwarden. */
  async #open({ background = true } = {}) {
    const cached = await this.#readCache();
    let loaded = false;
    if (cached) {
      try { await this.vault.load(cached.ciphers); loaded = true; this.syncedAt = cached.at; } catch { await this.#dropCache(); }
    }
    if (!loaded) { await this.sync(); return; }
    if (this.#now() - cached.at > SYNC_MAX_AGE_MS && background) this.sync().catch((e) => { this.lastError = e; this.#emit('items'); });
  }

  // --- Anmelden ------------------------------------------------------------------------------------------------
  /**
   * Entsperren mit E-Mail und Master-Passwort. Antwort `{status: 'ok'}` oder `{status: 'two_factor', providers}` (dann `unlockTwoFactor`).
   * Fehler als VaultError (vault.login_failed bei falschem Passwort oder unbekanntem Konto, vault.unlock_failed, vault.network, ...).
   */
  async unlock({ email, password }) {
    if (!this.person) throw new VaultError('vault.person_missing');
    const mail = normalizeEmail(email);
    if (!mail || !password) throw new VaultError('vault.login_failed', 'empty');
    this.cancelPending();
    await this.#dropForeign();
    await this.lock.useAccount(mail, normalizeOrigin(this.baseUrl), this.person);
    const pre = await this.api.prelogin(mail);
    const params = kdfParams(pre);
    this.lock.checkKdf(params);                                  // before anything is derived: a server must not weaken the key
    const masterKey = await deriveMasterKey(password, mail, params, this.deps);
    const hash = await masterPasswordHash(masterKey, password, this.deps);
    return this.#login({ mail, masterKey, hash, params });
  }

  /** Bricht eine begonnene Anmeldung in zwei Schritten ab (der Master-Key im Speicher wird genullt). */
  cancelPending() { clearTimeout(this.#pendingTimer); this.#pendingTimer = null; this.#pending?.masterKey?.fill(0); this.#pending = null; }
  #pendingTimer = null;

  /** Drops a half-done two-step login whose 5 minutes are over (the master key in it is zeroed). Called by the timer set with the login and by the tick of the page. */
  expirePending() { if (this.#pending && this.#now() > this.#pending.until) this.cancelPending(); }

  /** Der zweite Schritt, wenn Vaultwarden einen Code verlangt hat. `token`: der Code; `provider` (Standard: App-Code). */
  async unlockTwoFactor({ token, provider, remember = false }) {
    const p = this.#pending;
    if (!p || this.#now() > p.until) { this.#pending = null; throw new VaultError('vault.login_failed', 'no pending login'); }
    return this.#login({ ...p, twoFactor: { token: String(token).replace(/\s+/g, ''), provider: provider ?? p.provider, remember } });
  }

  async #login({ mail, masterKey, hash, params, twoFactor }) {
    let res;
    try {
      res = await this.api.login({ email: mail, hash, deviceId: this.#deviceId(), twoFactor });
    } catch (e) {
      // ein falscher Code laesst es beim zweiten Versuch; alles andere beendet die Anmeldung
      if (!(twoFactor && e instanceof VaultError && e.code === 'vault.two_factor_failed')) { this.#pending = null; masterKey.fill(0); }
      throw e;
    }
    if (res.status === 'two_factor') {
      const provider = res.providers.includes(TWO_FACTOR.authenticator) ? TWO_FACTOR.authenticator : res.providers.includes(TWO_FACTOR.email) ? TWO_FACTOR.email : res.providers[0];
      if (provider !== TWO_FACTOR.authenticator && provider !== TWO_FACTOR.email && provider !== TWO_FACTOR.recoveryCode) { masterKey.fill(0); throw new VaultError('vault.two_factor_unsupported'); }
      this.#pending = { mail, masterKey, hash, params, provider, until: this.#now() + PENDING_MS };
      clearTimeout(this.#pendingTimer);
      this.#pendingTimer = setTimeout(() => this.expirePending(), PENDING_MS + 1000);       // the clock of the page may differ a little: expirePending checks the deadline itself
      this.#pendingTimer?.unref?.();
      return { status: 'two_factor', providers: res.providers, provider };
    }
    this.#pending = null;
    try {
      if (!res.key) throw new VaultError('vault.bad_response', 'no account key');
      await this.lock.unlockWithPassword(masterKey, res.key);
      this.lock.rememberKdf(params);                             // the key opened the account key: these are the real values
    } finally { masterKey.fill(0); }
    this.#local.setItem(KEY_EMAIL, JSON.stringify({ v: 1, person: this.person, email: mail }));
    if (res.refreshToken) await this.#writeToken(res.refreshToken);
    this.#access = res.accessToken ? { token: res.accessToken, until: this.#now() + Math.max(60, (res.expiresIn ?? 3600) - 60) * 1000 } : null;
    try { await this.sync(); } catch (e) { this.#wipeMemory(); this.lock.lockNow(); throw e; }
    this.#emit('unlocked');
    return { status: 'ok' };
  }

  #deviceId() {
    let id = this.#local.getItem(KEY_DEVICE_ID);
    if (!id) { id = newDeviceId(this.deps); this.#local.setItem(KEY_DEVICE_ID, id); }
    return id;
  }

  async unlockWithPin(pin) {
    await this.lock.unlockWithPin(pin);
    try { await this.#open(); } catch (e) { this.lastError = e; this.lockNow(); throw e; }
    this.#emit('unlocked');
  }

  async unlockWithBiometric() {
    await this.lock.unlockWithBiometric();
    try { await this.#open(); } catch (e) { this.lastError = e; this.lockNow(); throw e; }
    this.#emit('unlocked');
  }

  pinAvailable() { return !!this.email && this.lock.pinAvailable(); }
  biometricAvailable() { return !!this.email && this.lock.biometricAvailable(); }

  // --- Sperren -------------------------------------------------------------------------------------------------
  #wipeMemory() { this.vault.lock(); this.#access = null; this.cancelPending(); this.syncedAt = null; }

  lockNow() {
    this.lock.lockNow();
    this.#wipeMemory();
    this.#emit('locked');
  }

  /** Bei jeder Benutzung rufen (schiebt das Ende der Sperrzeit vor). false: die Zeit war um, es wurde gesperrt. */
  touch() {
    if (!this.vault.unlocked) return false;
    if (this.lock.touch()) return true;
    this.#wipeMemory();
    this.#emit('locked');
    return false;
  }

  /**
   * Prueft, ob die Sitzung woanders beendet wurde (ein anderer Tab hat gesperrt, der Eintrag ist weg oder abgelaufen) und sperrt dann sofort.
   * Rueckgabe: true, wenn gesperrt wurde. Vom Takt der Oberflaeche und vom `storage`-Ereignis gerufen.
   */
  checkLock() {
    if (!this.vault.unlocked || !this.lock.lostSession()) return false;
    this.lockNow();
    return true;
  }

  /** Das `storage`-Ereignis eines anderen Tabs: Sitzung oder PIN geloescht (oder alles geleert) heisst hier sperren. `key` null: der Speicher wurde geleert. */
  storageChanged({ key, newValue } = {}) {
    if (!(key === null || ((key === KEY_SESSION || key === KEY_PIN) && newValue === null))) return;
    if (this.vault.unlocked) this.lockNow(); else this.cancelPending();            // a lock elsewhere also ends a two-step login that is waiting for its code
  }

  /** Millisekunden bis zur Sperre, oder null (nie von selbst). */
  msUntilLock() {
    const at = this.lock.expiresAt();
    return at === null ? null : Math.max(0, at - this.#now());
  }

  async forgetDevice() {
    await this.lock.forgetDevice();
    this.#wipeMemory();
    for (const k of [KEY_EMAIL, KEY_TOKEN, KEY_DEVICE_ID]) this.#local.removeItem(k);
    await this.#dropCache();
    this.#emit('locked');
  }

  // --- Abgleich mit Vaultwarden ----------------------------------------------------------------------------------
  /** Holt die Eintraege neu (ein Aufruf zur Zeit). Antwort: die Eintraege. */
  sync() {
    this.#syncing ??= this.#doSync().finally(() => { this.#syncing = null; });
    return this.#syncing;
  }

  async #doSync() {
    if (!this.vault.unlocked) throw new VaultError('vault.locked');
    const res = await this.api.sync(await this.#accessToken());
    const items = await this.vault.load(res.ciphers);
    this.syncedAt = this.#now();
    this.lastError = null;
    await this.#writeCache(res.ciphers);
    this.#emit('items');
    return items;
  }

  /** Ein gueltiges Zugriffs-Token: das im Speicher, sonst ein neues mit dem gespeicherten Auffrisch-Token. */
  async #accessToken() {
    if (this.#access && this.#now() < this.#access.until) return this.#access.token;
    const token = await this.#readToken();
    if (!token) throw new VaultError('vault.session_expired');
    let r;
    try { r = await this.api.refresh(token); } catch (e) {
      if (e instanceof VaultError && e.code === 'vault.session_expired') this.#local.removeItem(KEY_TOKEN);
      throw e;
    }
    if (r.refreshToken) await this.#writeToken(r.refreshToken);
    this.#access = { token: r.accessToken, until: this.#now() + Math.max(60, (r.expiresIn ?? 3600) - 60) * 1000 };
    return r.accessToken;
  }

  // --- Bearbeiten (Schritt 5) --------------------------------------------------------------------------------------
  /** Darf der Eintrag bearbeitet werden (eigener Tresor, nicht im Papierkorb, nicht schreibgeschuetzt)? */
  canEdit(item) { return !!item && this.vault.canEdit(item.id); }

  /** Beginnt das Bearbeiten eines Eintrags: `{id, raw, model}` (Vault.beginEdit). */
  beginEdit(id) { return this.vault.beginEdit(id); }

  /**
   * Speichert das Formular (`edited`, geprueft mit validateEdit): baut die Anfrage aus dem Stand beim Beginn, liest alle neuen Verschluesselungen noch
   * einmal (sonst `vault.edit_selfcheck`, nichts wird gesendet), sendet sie mit dem Aenderungsdatum, das wir kannten (ein Eintrag, der unterdessen woanders
   * geaendert wurde, ist `vault.edit_conflict`), und uebernimmt die Antwort des Servers in den Speicher und in den Zwischenspeicher. Gibt den neuen Eintrag zurueck.
   */
  async saveEdit(handle, edited) {
    if (!this.vault.unlocked) throw new VaultError('vault.locked');
    const key = await this.vault.itemKey(handle.raw);
    const { body, seals } = await buildEditRequest({ raw: handle.raw, original: handle.model, edited, key, deps: this.deps, now: this.#now() });
    await selfCheck(seals, key, this.deps);
    let answer;
    try {
      answer = await this.api.updateCipher(await this.#accessToken(), handle.id, body);
    } catch (e) {
      if (!(e instanceof VaultError && e.code === 'vault.session_expired' && this.#access)) throw e;
      this.#access = null;                                        // the access token ran out: one more try with a fresh one (a 401 means nothing was saved)
      answer = await this.api.updateCipher(await this.#accessToken(), handle.id, body);
    }
    let item = null;
    try {
      if (String(answer.id ?? answer.Id) !== handle.id) throw new VaultError('vault.bad_response', 'other id');
      item = await this.vault.replace(answer);
      await this.#patchCache(answer);
    } catch {
      item = (await this.sync()).find((i) => i.id === handle.id) ?? null;    // an answer that cannot be read: take everything from the server
    }
    this.#emit('items');
    return item;
  }

  // --- Token und Zwischenspeicher ------------------------------------------------------------------------------------
  async #writeToken(refreshToken) {
    try {
      this.#local.setItem(KEY_TOKEN, JSON.stringify({ v: 1, acct: this.lock.acct, wrapped: await this.lock.device.wrap(utf8(refreshToken)) }));
    } catch { /* ohne Token geht es bis zum Sperren, danach braucht es das Master-Passwort */ }
  }

  async #readToken() {
    const e = readJson(this.#local, KEY_TOKEN);
    if (!e || e.v !== 1 || e.acct !== this.lock.acct || typeof e.wrapped !== 'string') { if (e) this.#local.removeItem(KEY_TOKEN); return null; }
    try { return fromUtf8(await this.lock.device.unwrap(e.wrapped)); } catch { this.#local.removeItem(KEY_TOKEN); return null; }
  }

  async #writeCache(ciphers) {
    try { await this.#cache.put(CACHE_NAME, { v: 1, acct: this.lock.acct, at: this.#now(), ciphers }); } catch { /* ohne Zwischenspeicher holt jede Seite neu */ }
  }

  async #readCache() {
    try {
      const e = await this.#cache.get(CACHE_NAME);
      if (!e) return null;
      if (e.v !== 1 || e.acct !== this.lock.acct || !Array.isArray(e.ciphers) || typeof e.at !== 'number') { await this.#dropCache(); return null; }
      return e;
    } catch { return null; }
  }

  /** Ersetzt einen Eintrag im Zwischenspeicher (verschluesselt, wie der Server ihn liefert); der Zeitpunkt des letzten Abgleichs bleibt. */
  async #patchCache(cipher) {
    try {
      const e = await this.#readCache();
      if (!e) return;
      const at = (c) => c.id ?? c.Id;
      await this.#cache.put(CACHE_NAME, { ...e, ciphers: [...e.ciphers.filter((c) => at(c) !== at(cipher)), cipher] });
    } catch { /* der naechste Abgleich holt es */ }
  }

  async #dropCache() { try { await this.#cache.delete(CACHE_NAME); } catch { /* egal */ } }

  // --- Eintraege ------------------------------------------------------------------------------------------------
  /** Die Eintraege, die zu einer Verbindung passen (`{host, port, protocol, user}`), der gemerkte zuerst. */
  matches(target, remembered) { return matchItems(this.vault.items, target, { remembered: remembered || [] }); }

  /** Der Code einer Zwei-Faktor-Angabe eines Eintrags jetzt, `{code, secondsLeft, period}`, oder null ohne eine. Ein unlesbares Geheimnis wirft VaultError. */
  async totp(item) {
    const text = item?.login?.totp;
    if (!text) return null;
    return totpNow(text, this.#now(), this.deps);
  }

  /** Fuer die Anzeige in der Geraete-Einstellung: Zustand dieses Geraets. */
  deviceState() {
    return { email: this.email, unlocked: this.vault.unlocked, count: this.vault.items.length, settings: this.lock.settings(), pinAvailable: this.pinAvailable(), biometricAvailable: this.biometricAvailable() };
  }

  setLockTime(value) { return this.lock.setLockTime(value); }
  enablePin(pin) { return this.lock.enablePin(pin); }
  disablePin() { this.lock.disablePin(); }
  enableBiometric() { return this.lock.enableBiometric(); }
  disableBiometric() { this.lock.disableBiometric(); }
}
