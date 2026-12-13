/**
 * Vault: sperren und entsperren (Schritt 2). Kein DOM; Speicher, Uhr, Krypto und WebAuthn werden uebergeben
 * (`deps`: localStorage, sessionStorage, keyStore, credentials, now, hostname, crypto, pinIterations), so laeuft es
 * in node mit Attrappen. Entscheidung 9 in docs/DECISIONS.md.
 *
 * Warum: die Seiten von Remote sind volle Seitenladungen. Der geoeffnete Tresor muss eine Navigation innerhalb der
 * Sperrzeit ueberleben, ohne dass der Kontoschluessel (64 Byte) je lesbar abgelegt wird. Darum liegt er nur
 * verpackt im Speicher des Browsers, und zwar mit dem Geraeteschluessel (devicekey.js: nicht auslesbar, in IndexedDB).
 *
 *  - Sitzung: nach dem Entsperren mit dem Master-Passwort `{ v, acct, until, key }` in localStorage
 *    (`remote.vault.session`), bei der Sperrzeit "browser" in sessionStorage. `until` = jetzt + Sperrzeit, null bei
 *    "browser" und "never". `resume()` beim Laden einer Seite packt aus, wenn nicht abgelaufen; `touch()` schiebt
 *    `until` bei jeder Benutzung vor (Leerlauf). `lockNow()` loescht die Sitzung.
 *  - PIN (neu 6 bis 8 Ziffern; aeltere mit 4 oder 5 Ziffern gehen weiter, bis sie geaendert werden): PBKDF2-SHA256 (600000 Runden, eigenes Salz) -> AES-GCM-Schluessel, der den vom
 *    Geraeteschluessel verpackten Kontoschluessel nochmals verpackt (doppelt: die PIN allein nutzt ausserhalb dieses
 *    Geraets nichts). 5 falsche PINs loeschen den Eintrag; dann gilt wieder nur das Master-Passwort. Der Zaehler steht
 *    im Eintrag; er schuetzt gegen jemanden an der Tastatur, nicht gegen Skript auf der Seite (das hat den Geraeteschluessel).
 *  - Fingerabdruck/Gesicht: WebAuthn PRF. Ein Passkey des Geraets liefert aus einem Salz 32 Byte; HKDF macht daraus den
 *    AES-GCM-Schluessel, der wie bei der PIN den verpackten Kontoschluessel nochmals verpackt. Kann der Browser oder
 *    das Geraet kein PRF, ist das `vault.biometric_unsupported` (die Oberflaeche bietet dann nur die PIN an).
 *  - Nach einem Neustart des Browsers gilt "erst Master-Passwort": ist die Sperrzeit nicht "never", sind PIN und
 *    Fingerabdruck nur nutzbar, wenn `remote.vault.started` in sessionStorage steht; das schreibt nur ein Entsperren
 *    mit dem Master-Passwort in dieser Browser-Sitzung. GRENZE: sessionStorage gilt in manchen Browsern je Tab; ein
 *    neuer Tab verlangt dann das Master-Passwort. In einem echten Browser nicht geprueft (docs/STATE.md).
 *  - Jeder Eintrag traegt einen Hash aus Server-Ursprung, E-Mail des Kontos und der angemeldeten Person von Remote (`acct`); `useAccount()` loescht Eintraege eines anderen Kontos oder Servers.
 *
 * Nur Web Crypto (Regel C-13): AES-GCM, PBKDF2, HKDF, SHA-256. Stabile Fehlercodes `vault.*`.
 */
import { VaultError, utf8, fromUtf8, b64encode, b64decode } from './encstring.js';
import { DeviceKey, seal, open } from './devicekey.js';
import { normalizeEmail, normalizeOrigin, kdfWeaker } from './kdf.js';

export const KEY_SESSION = 'remote.vault.session';
export const KEY_PIN = 'remote.vault.pin';
export const KEY_BIO = 'remote.vault.bio';
export const KEY_SETTINGS = 'remote.vault.settings';
export const KEY_STARTED = 'remote.vault.started';
export const KEY_KDF = 'remote.vault.kdf';

/** Erlaubte Sperrzeiten: Minuten Leerlauf, bis der Browser geschlossen wird, nie. */
export const LOCK_TIMES = [1, 15, 60, 'browser', 'never'];
export const DEFAULT_LOCK_TIME = 15;
export const PIN_TRIES = 5;
/** Laenge einer neuen PIN. Eine PIN ist eine Bequemlichkeitssperre gegen Leute ohne Entwicklerwerkzeug, keine Mauer gegen Skript auf der Seite (Entscheidung 9); 6 Ziffern machen das Raten ohne Netz langsamer. */
export const PIN_MIN = 6;
export const PIN_MAX = 8;
export const PIN_ITERATIONS = 600000;
const PRF_INFO = 'remote.vault.prf';

const readJson = (storage, key) => {
  try { const t = storage?.getItem(key); return t ? JSON.parse(t) : null; } catch { return null; }
};
const toBytes = (x) => (x instanceof Uint8Array ? new Uint8Array(x) : ArrayBuffer.isView(x) ? new Uint8Array(x.buffer.slice(x.byteOffset, x.byteOffset + x.byteLength)) : new Uint8Array(x));

export class VaultLock {
  constructor(vault, deps = {}) {
    this.vault = vault;
    this.deps = deps;
    this.device = new DeviceKey(deps);
    this.acct = null;
    this.#hadSession = false;
  }

  /** Ob diese Seite eine Sitzung geschrieben oder wieder aufgenommen hat: dann ist ein fehlender Eintrag "woanders gesperrt", nicht "nie gespeichert". */
  #hadSession;

  // --- Umgebung ------------------------------------------------------------------------------------------------
  get #crypto() {
    const c = this.deps.crypto ?? globalThis.crypto;
    if (!c?.subtle) throw new VaultError('vault.no_crypto');
    return c;
  }
  get #local() { return this.deps.localStorage ?? globalThis.localStorage; }
  get #tab() { return this.deps.sessionStorage ?? globalThis.sessionStorage; }
  #now() { return this.deps.now ? this.deps.now() : Date.now(); }
  #random(n) { return this.#crypto.getRandomValues(new Uint8Array(n)); }
  #needAccount() { if (!this.acct) throw new VaultError('vault.account_missing'); }

  // --- Konto ---------------------------------------------------------------------------------------------------
  /**
   * Bindet an das Konto: E-Mail, Server (Ursprung) UND die angemeldete Person von Remote (`person`, die Kennung, die die Seite gibt; nicht geheim).
   * Ohne die Person bekaeme eine zweite Person im gleichen Browserprofil den offenen Tresor der ersten. Eintraege eines anderen Kontos oder eines anderen Servers (und unlesbare, auch die
   * aelteren, die nur an die E-Mail gebunden waren) werden geloescht: ein anderer Server mit der gleichen E-Mail bekommt nichts, was zum
   * ersten gehoert. Vor allen anderen Aufrufen zu rufen.
   */
  async useAccount(email, origin, person = '') {
    const hash = await this.#crypto.subtle.digest('SHA-256', utf8(normalizeOrigin(origin) + '\n' + normalizeEmail(email) + '\n' + String(person)));
    const acct = b64encode(new Uint8Array(hash));
    if (acct !== this.acct) this.#hadSession = false;
    this.acct = acct;
    for (const [storage, key] of [[this.#local, KEY_SESSION], [this.#tab, KEY_SESSION], [this.#local, KEY_PIN], [this.#local, KEY_BIO], [this.#local, KEY_KDF]]) {
      const e = readJson(storage, key);
      if (storage.getItem(key) !== null && (!e || e.v !== 1 || e.acct !== this.acct)) storage.removeItem(key);
    }
  }

  // --- Schluesselableitung des Kontos ----------------------------------------------------------------------------
  /**
   * Wirft `vault.kdf_weaker`, wenn die Werte des Servers schwaecher sind als die, mit denen dieses Konto zuletzt entsperrt wurde: ein
   * feindlicher Server soll den Schluessel nicht still schwaechen (kdf.js). Vor dem Ableiten rufen; "Dieses Geraet vergessen" setzt es zurueck.
   */
  checkKdf(params) {
    this.#needAccount();
    if (kdfWeaker(params, this.#entry(KEY_KDF))) throw new VaultError('vault.kdf_weaker');
  }

  /** Merkt die Werte nach einem erfolgreichen Entsperren (nicht geheim, nur Zahlen; an Konto und Server gebunden wie alle Eintraege). */
  rememberKdf({ kdf, iterations, memory, parallelism }) {
    this.#needAccount();
    try { this.#local.setItem(KEY_KDF, JSON.stringify({ v: 1, acct: this.acct, kdf, iterations, memory, parallelism })); } catch { /* ohne Merkzettel gilt nur die Untergrenze */ }
  }

  // --- Einstellungen -------------------------------------------------------------------------------------------
  #lockTime() {
    const v = readJson(this.#local, KEY_SETTINGS)?.timeoutMinutes;
    return LOCK_TIMES.includes(v) ? v : DEFAULT_LOCK_TIME;
  }

  /** `{ timeoutMinutes, pin, biometric }`; pin und biometric sagen, ob ein Eintrag da ist. */
  settings() {
    return {
      timeoutMinutes: this.#lockTime(),
      pin: this.#entry(KEY_PIN) !== null,
      biometric: this.#entry(KEY_BIO) !== null,
    };
  }

  /** Aendert die Sperrzeit und zieht eine offene Sitzung mit um (anderer Speicher, neues `until`). */
  async setLockTime(value) {
    if (!LOCK_TIMES.includes(value)) throw new VaultError('vault.setting_invalid', 'lock time');
    const old = this.#sessionEntry();
    const alive = old && !this.#expired(old.entry);
    this.#local.setItem(KEY_SETTINGS, JSON.stringify({ v: 1, timeoutMinutes: value }));
    if (alive) this.#storeSession({ ...old.entry, until: this.#until() });
    else old?.home.removeItem(KEY_SESSION);
  }

  #until() {
    const t = this.#lockTime();
    return typeof t === 'number' ? this.#now() + t * 60_000 : null;
  }

  #entry(key) {
    const e = readJson(this.#local, key);
    return e && e.v === 1 && (!this.acct || e.acct === this.acct) ? e : null;
  }

  /** Ob PIN oder Fingerabdruck jetzt benutzt werden duerfen (die Regel "erst Master-Passwort"). */
  #restartOk() {
    return this.#lockTime() === 'never' || this.#tab.getItem(KEY_STARTED) === '1';
  }
  pinAvailable() { return this.#entry(KEY_PIN) !== null && this.#restartOk(); }
  biometricAvailable() { return this.#entry(KEY_BIO) !== null && this.#restartOk(); }

  // --- Sitzung -------------------------------------------------------------------------------------------------
  #sessionHome() { return this.#lockTime() === 'browser' ? this.#tab : this.#local; }

  /** Die Sitzung im Speicher, der zur Sperrzeit gehoert; ein Eintrag des anderen Speichers wird geloescht. */
  #sessionEntry() {
    const home = this.#sessionHome();
    (home === this.#tab ? this.#local : this.#tab).removeItem(KEY_SESSION);
    const e = readJson(home, KEY_SESSION);
    if (!e) return null;
    if (e.v !== 1 || e.acct !== this.acct || typeof e.key !== 'string') { home.removeItem(KEY_SESSION); return null; }
    return { home, entry: e };
  }

  #expired(entry) {
    const numeric = typeof this.#lockTime() === 'number';
    if (typeof entry.until === 'number') return this.#now() >= entry.until;
    return numeric; // ohne Zeitpunkt nur bei "browser" und "never" gueltig
  }

  #storeSession(entry) {
    const home = this.#sessionHome();
    (home === this.#tab ? this.#local : this.#tab).removeItem(KEY_SESSION);
    home.setItem(KEY_SESSION, JSON.stringify(entry));
  }

  async #writeSession(raw) {
    this.#needAccount();
    this.#storeSession({ v: 1, acct: this.acct, until: this.#until(), key: await this.device.wrap(raw) });
    this.#hadSession = true;
  }

  /** Der Kontoschluessel aus der laufenden Sitzung (zum Einrichten von PIN und Fingerabdruck). */
  async #sessionRaw() {
    this.#needAccount();
    const s = this.#sessionEntry();
    if (!s || this.#expired(s.entry)) throw new VaultError('vault.locked');
    try { return await this.device.unwrap(s.entry.key); } catch { throw new VaultError('vault.locked'); }
  }

  /**
   * Entsperren mit dem Master-Key (aus kdf.js) und dem verschluesselten Kontoschluessel. Legt die Sitzung an
   * und setzt die Marke "in dieser Browser-Sitzung mit dem Master-Passwort entsperrt".
   * Antwort `{ persisted }`: false, wenn die Sitzung nicht gespeichert werden konnte (dann ist der Tresor offen,
   * aber die naechste Seite sperrt wieder).
   */
  async unlockWithPassword(masterKey, encryptedAccountKey) {
    this.#needAccount();
    let persisted = false;
    await this.vault.unlock(masterKey, encryptedAccountKey, {
      onRawKey: async (raw) => {
        try { await this.#writeSession(raw); persisted = true; } catch { /* Tresor bleibt offen, nur nicht ueber die Seite hinaus */ }
      },
    });
    try { this.#tab.setItem(KEY_STARTED, '1'); } catch { /* ohne Marke gehen PIN und Fingerabdruck nicht */ }
    return { persisted };
  }

  /** Beim Laden einer Seite: offene Sitzung wieder aufnehmen. true, wenn der Tresor danach offen ist. */
  async resume() {
    this.#needAccount();
    if (this.vault.unlocked) return true;
    const s = this.#sessionEntry();
    if (!s) return false;
    if (this.#expired(s.entry)) { s.home.removeItem(KEY_SESSION); return false; }
    try {
      const raw = await this.device.unwrap(s.entry.key);
      if (raw.length !== 64) throw new VaultError('vault.key_invalid');
      await this.vault.unlockWithUserKey(raw);
    } catch {
      s.home.removeItem(KEY_SESSION);
      return false;
    }
    this.#storeSession({ ...s.entry, until: this.#until() });
    this.#hadSession = true;
    return true;
  }

  /**
   * Ob die Sitzung dieser Seite woanders beendet wurde: sie hatte eine (geschrieben oder aufgenommen), und der Eintrag ist weg
   * oder abgelaufen (ein anderer Tab hat gesperrt, die Sperrzeit ist um). Ohne eigene Sitzung (Speichern ging nicht) false:
   * dann ist der Tresor nur bis zur naechsten Seite offen.
   */
  lostSession() {
    if (!this.#hadSession || !this.vault.unlocked || !this.acct) return false;
    const s = this.#sessionEntry();
    return !s || this.#expired(s.entry);
  }

  /**
   * Bei jeder Benutzung rufen: schiebt das Ende der Sperrzeit vor (Leerlauf). false, wenn die Zeit schon um ist
   * oder die Sitzung woanders beendet wurde; dann wird gesperrt: Sperren in einem Tab sperrt alle.
   */
  touch() {
    if (!this.vault.unlocked) return false;
    if (this.lostSession()) { this.lockNow(); return false; }
    const s = this.#sessionEntry();
    if (!s) return true;
    if (typeof s.entry.until === 'number') this.#storeSession({ ...s.entry, until: this.#until() });
    return true;
  }

  /** Wann die Sitzung ablaeuft (ms der Uhr des Browsers), oder null: es gibt keine, oder sie laeuft nicht von selbst ab (Sperrzeit "browser" oder "never"). Fuer die Anzeige "sperrt in ...". */
  expiresAt() {
    const s = this.acct ? this.#sessionEntry() : null;
    return s && typeof s.entry.until === 'number' ? s.entry.until : null;
  }

  /** Sofort sperren: Sitzung loeschen, Schluessel und Eintraege im Speicher loslassen. PIN und Fingerabdruck bleiben. */
  lockNow() {
    this.#hadSession = false;
    this.#local.removeItem(KEY_SESSION);
    this.#tab.removeItem(KEY_SESSION);
    this.vault.lock();
  }

  /** Alles loeschen, was dieses Geraet vom Tresor weiss: Sitzung, PIN, Fingerabdruck, die gemerkten Werte der Schluesselableitung, Marke und den Geraeteschluessel. */
  async forgetDevice() {
    this.lockNow();
    this.#local.removeItem(KEY_PIN);
    this.#local.removeItem(KEY_BIO);
    this.#local.removeItem(KEY_KDF);
    this.#tab.removeItem(KEY_STARTED);
    await this.device.forget();
  }

  /** Nach PIN oder Fingerabdruck: Sitzung anlegen und den Tresor mit dem Schluessel oeffnen (`raw` wird genullt). */
  async #openWith(raw) {
    try { await this.#writeSession(raw); } catch { /* wie beim Passwort */ }
    await this.vault.unlockWithUserKey(raw);
  }

  // --- PIN -----------------------------------------------------------------------------------------------------
  async #pinKey(pin, salt) {
    const c = this.#crypto;
    const base = await c.subtle.importKey('raw', utf8(pin), 'PBKDF2', false, ['deriveKey']);
    return c.subtle.deriveKey(
      { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: this.deps.pinIterations ?? PIN_ITERATIONS },
      base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }

  /** PIN einrichten; der Tresor muss offen sein (Sitzung da). */
  async enablePin(pin) {
    if (typeof pin !== 'string' || !new RegExp(`^\\d{${PIN_MIN},${PIN_MAX}}$`).test(pin)) throw new VaultError('vault.pin_invalid');   // only a NEW PIN is checked: unlockWithPin takes older 4 and 5 digit ones
    const raw = await this.#sessionRaw();
    try {
      const salt = this.#random(16);
      const inner = await this.device.wrap(raw);
      const wrapped = await seal(await this.#pinKey(pin, salt), utf8(inner), this.deps);
      this.#local.setItem(KEY_PIN, JSON.stringify({ v: 1, acct: this.acct, salt: b64encode(salt), wrapped, tries: 0 }));
    } finally { raw.fill(0); }
  }

  disablePin() { this.#local.removeItem(KEY_PIN); }

  /**
   * Entsperren mit der PIN. Es laeuft nie zwei Versuche zugleich (`vault.pin_busy`): jeder liest den Eintrag und zaehlt, bevor die 600000 Runden laufen,
   * und mehrere gleichzeitige Versuche gaeben mehr Versuche als PIN_TRIES. Ein Eintrag, dessen Zaehler schon aufgebraucht ist, wird nicht mehr geprueft.
   */
  async unlockWithPin(pin) {
    this.#needAccount();
    if (this.#pinBusy) throw new VaultError('vault.pin_busy');
    this.#pinBusy = true;
    try { await this.#unlockWithPin(pin); } finally { this.#pinBusy = false; }
  }
  #pinBusy = false;

  async #unlockWithPin(pin) {
    const e = this.#entry(KEY_PIN);
    if (!e) throw new VaultError('vault.pin_missing');
    if (!this.#restartOk()) throw new VaultError('vault.master_first');
    const before = Number.isInteger(e.tries) ? e.tries : 0;
    if (before >= PIN_TRIES) { this.disablePin(); throw new VaultError('vault.pin_reset'); }   // used up: nothing is derived
    const used = before + 1;
    // Der Versuch wird vor der Pruefung gezaehlt, damit ein Abbruch mittendrin ihn nicht umgeht.
    this.#local.setItem(KEY_PIN, JSON.stringify({ ...e, tries: used }));
    let raw = null;
    try {
      let inner;
      try {
        inner = fromUtf8(await open(await this.#pinKey(String(pin), b64decode(e.salt)), e.wrapped, this.deps));
      } catch {
        if (used >= PIN_TRIES) { this.disablePin(); throw new VaultError('vault.pin_reset'); }
        const err = new VaultError('vault.pin_wrong', `${PIN_TRIES - used} left`);
        err.triesLeft = PIN_TRIES - used;
        throw err;
      }
      try {
        raw = await this.device.unwrap(inner);
        if (raw.length !== 64) throw new Error('length');
      } catch {
        // Die PIN stimmt, aber der Geraeteschluessel nicht (anderes Geraet, geloescht): der Eintrag ist wertlos.
        this.disablePin();
        throw new VaultError('vault.pin_reset');
      }
    } catch (err) {
      raw?.fill(0);
      throw err;
    }
    const now = this.#entry(KEY_PIN);                           // the entry may be gone meanwhile (another tab used the tries up): then a right PIN does not bring it back
    if (!now || now.salt !== e.salt || now.wrapped !== e.wrapped) { raw.fill(0); throw new VaultError('vault.pin_missing'); }
    this.#local.setItem(KEY_PIN, JSON.stringify({ ...now, tries: 0 }));
    await this.#openWith(raw);
  }

  // --- Fingerabdruck / Gesicht (WebAuthn PRF) ---------------------------------------------------------------------
  async #prfKey(prf) {
    const c = this.#crypto;
    const base = await c.subtle.importKey('raw', prf, 'HKDF', false, ['deriveKey']);
    return c.subtle.deriveKey(
      { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: utf8(PRF_INFO) },
      base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }

  #credentials() {
    const c = this.deps.credentials ?? globalThis.navigator?.credentials;
    if (!c?.create || !c?.get) throw new VaultError('vault.biometric_unsupported');
    return c;
  }

  async #credCall(fn) {
    try { return await fn(); } catch (e) {
      if (e instanceof VaultError) throw e;
      if (e?.name === 'NotAllowedError' || e?.name === 'AbortError') throw new VaultError('vault.biometric_cancelled');
      throw new VaultError('vault.biometric_failed', String(e?.name ?? e?.message ?? ''));
    }
  }

  #prfBytes(result) {
    const first = result?.getClientExtensionResults?.()?.prf?.results?.first;
    return first ? toBytes(first) : null;
  }

  async #assertion(credId, salt) {
    const cred = await this.#credCall(() => this.#credentials().get({
      publicKey: {
        challenge: this.#random(32),
        rpId: this.#hostname(),
        allowCredentials: [{ type: 'public-key', id: credId }],
        userVerification: 'required',
        extensions: { prf: { eval: { first: salt } } },
      },
    }));
    return this.#prfBytes(cred);
  }

  #hostname() {
    const h = this.deps.hostname ?? globalThis.location?.hostname;
    if (!h) throw new VaultError('vault.biometric_unsupported');
    return h;
  }

  /**
   * Fingerabdruck/Gesicht einrichten (aus einer Eingabe der Person heraus aufrufen, WebAuthn verlangt das).
   * Kann das Geraet kein PRF: `vault.biometric_unsupported`, es wird nichts gespeichert.
   */
  async enableBiometric() {
    const credentials = this.#credentials();
    const rpId = this.#hostname();
    const raw = await this.#sessionRaw();
    try {
      const salt = this.#random(32);
      const cred = await this.#credCall(() => credentials.create({
        publicKey: {
          challenge: this.#random(32),
          rp: { id: rpId, name: 'Remote' },
          user: { id: this.#random(16), name: 'vault', displayName: 'Vault' },
          pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
          authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'preferred' },
          extensions: { prf: { eval: { first: salt } } },
        },
      }));
      if (!cred?.rawId || cred.getClientExtensionResults?.()?.prf?.enabled !== true) throw new VaultError('vault.biometric_unsupported');
      const credId = toBytes(cred.rawId);
      // Manche Geraete liefern das Ergebnis erst beim Abrufen, nicht schon beim Anlegen.
      const prf = this.#prfBytes(cred) ?? await this.#assertion(credId, salt);
      if (!prf) throw new VaultError('vault.biometric_unsupported');
      const inner = await this.device.wrap(raw);
      const wrapped = await seal(await this.#prfKey(prf), utf8(inner), this.deps);
      prf.fill(0);
      this.#local.setItem(KEY_BIO, JSON.stringify({ v: 1, acct: this.acct, credId: b64encode(credId), salt: b64encode(salt), wrapped }));
    } finally { raw.fill(0); }
  }

  disableBiometric() { this.#local.removeItem(KEY_BIO); }

  async unlockWithBiometric() {
    this.#needAccount();
    const e = this.#entry(KEY_BIO);
    if (!e) throw new VaultError('vault.biometric_missing');
    if (!this.#restartOk()) throw new VaultError('vault.master_first');
    this.#credentials();
    const prf = await this.#assertion(b64decode(e.credId), b64decode(e.salt));
    if (!prf) throw new VaultError('vault.biometric_failed', 'no prf result');
    let inner;
    try {
      inner = fromUtf8(await open(await this.#prfKey(prf), e.wrapped, this.deps));
    } catch {
      throw new VaultError('vault.biometric_failed', 'wrong passkey');
    } finally { prf.fill(0); }
    let raw;
    try {
      raw = await this.device.unwrap(inner);
      if (raw.length !== 64) throw new Error('length');
    } catch {
      this.disableBiometric();
      throw new VaultError('vault.biometric_reset');
    }
    await this.#openWith(raw);
  }
}
