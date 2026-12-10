/**
 * Vault: der Geraeteschluessel. Die Seiten von Remote sind volle Seitenladungen; damit der geoeffnete Tresor eine
 * Navigation innerhalb der Sperrzeit ueberlebt, wird der Kontoschluessel nur verpackt abgelegt (lock.js), und zwar
 * mit diesem Schluessel: ein AES-GCM-256-CryptoKey pro Browser, erzeugt mit extractable=false und in IndexedDB
 * gehalten (CryptoKey wird per Structured Clone gespeichert). Das Skript der Seite kann ihn benutzen, aber nie
 * als Bytes lesen; ohne ihn sind alle verpackten Eintraege auf diesem Geraet wertlos. `forget()` loescht ihn:
 * dann ist alles auf diesem Geraet vergessen. Kein DOM; der Speicher kommt als `deps.keyStore`
 * ({ get(name), put(name, key), delete(name) }, Promise-Werte), in node ist es eine Map.
 * Nur Web Crypto (Regel C-13).
 */
import { VaultError, b64encode, b64decode, concat } from './encstring.js';

const NAME = 'device';
const IV_LEN = 12;

const cryptoOf = (deps) => {
  const c = deps?.crypto ?? globalThis.crypto;
  if (!c?.subtle) throw new VaultError('vault.no_crypto');
  return c;
};

/** AES-GCM: "iv(12) | ct" als base64. Auch von lock.js fuer die Verpackung mit PIN und Passkey benutzt. */
export async function seal(key, bytes, deps) {
  const c = cryptoOf(deps);
  const iv = c.getRandomValues(new Uint8Array(IV_LEN));
  const ct = new Uint8Array(await c.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes));
  return b64encode(concat(iv, ct));
}

/** Gegenstueck zu `seal`; falscher Schluessel oder veraenderter Text -> `vault.wrap_invalid`. */
export async function open(key, text, deps) {
  const c = cryptoOf(deps);
  try {
    const all = b64decode(text);
    if (all.length < IV_LEN + 16) throw new Error('short');
    return new Uint8Array(await c.subtle.decrypt({ name: 'AES-GCM', iv: all.slice(0, IV_LEN) }, key, all.slice(IV_LEN)));
  } catch {
    throw new VaultError('vault.wrap_invalid');
  }
}

export class DeviceKey {
  constructor(deps = {}) {
    this.deps = deps;
  }

  get #store() {
    return this.deps.keyStore ?? (this.deps.keyStore = idbKeyStore());
  }

  async #key(create) {
    let key = await this.#store.get(NAME);
    if (!key && create) {
      const fresh = await cryptoOf(this.deps).subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
      await this.#store.put(NAME, fresh);
      // Zwei Tabs koennten gleichzeitig anlegen: gilt, was im Speicher steht (der Letzte gewinnt, der Verlierer sperrt nur neu).
      key = (await this.#store.get(NAME)) ?? fresh;
    }
    return key ?? null;
  }

  /** Ob es auf diesem Geraet schon einen Schluessel gibt. */
  async exists() { return (await this.#key(false)) !== null; }

  /** Bytes -> base64 von iv(12)|ct. Legt den Schluessel beim ersten Mal an. */
  async wrap(bytes) {
    return seal(await this.#key(true), bytes, this.deps);
  }

  /** Gegenstueck zu `wrap`. Ohne Schluessel `vault.device_key_missing` (es wird hier nie einer angelegt). */
  async unwrap(text) {
    const key = await this.#key(false);
    if (!key) throw new VaultError('vault.device_key_missing');
    try {
      return await open(key, text, this.deps);
    } catch (e) {
      throw e instanceof VaultError && e.code === 'vault.wrap_invalid' ? new VaultError('vault.device_key_invalid') : e;
    }
  }

  /** Den Schluessel loeschen: alles, was mit ihm verpackt wurde, ist danach nicht mehr lesbar. */
  async forget() { await this.#store.delete(NAME); }
}

/**
 * Der Speicher im Browser: IndexedDB, eine Datenbank, ein Objektspeicher. Wird nur benutzt, wenn `deps.keyStore`
 * fehlt (in node gibt es kein IndexedDB; dieser Teil ist dort nicht geprueft).
 */
export function idbKeyStore({ dbName = 'remote-vault', storeName = 'keys', indexedDB = globalThis.indexedDB } = {}) {
  const openDb = () => new Promise((resolve, reject) => {
    if (!indexedDB) { reject(new VaultError('vault.no_storage')); return; }
    const req = indexedDB.open(dbName, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(storeName);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(new VaultError('vault.no_storage', String(req.error?.name ?? '')));
  });
  const run = async (mode, make) => {
    const db = await openDb();
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, mode);
        const req = make(tx.objectStore(storeName));
        tx.oncomplete = () => resolve(req.result);
        tx.onerror = tx.onabort = () => reject(new VaultError('vault.no_storage', String(tx.error?.name ?? '')));
      });
    } finally { db.close(); }
  };
  return {
    get: (name) => run('readonly', (s) => s.get(name)).then((v) => v ?? null),
    put: (name, key) => run('readwrite', (s) => s.put(key, name)),
    delete: (name) => run('readwrite', (s) => s.delete(name)),
  };
}
