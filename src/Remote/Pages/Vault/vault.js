/**
 * Vault: den Tresor im Speicher oeffnen. Der Kontoschluessel (`Key`, "2.iv|ct|mac", 64 Byte) wird mit dem
 * gestreckten Master-Key entschluesselt; damit werden Zugangsdaten (Typ 1) und sichere Notizen (Typ 2) gelesen.
 * Ein Eintrag mit eigenem Schluessel (`key`) wird mit diesem gelesen. Entschluesselte Werte leben nur in den
 * Objekten dieser Klasse; `lock()` laesst alle Schluessel und Eintraege los (JavaScript kann Strings nicht
 * nullen, die Rohbytes der Schluessel werden genullt). Kein DOM.
 *
 * Nicht gelesen, mit Grund in `skipped`: Eintraege von Organisationen (`orgs`: RSA-Schluessel, TODO step "orgs"),
 * Karten, Identitaeten und SSH-Schluessel (`type`), Eintraege im neuen Blob-Format (`blob`), nicht lesbare (`error`).
 */
import { VaultError, decryptBytes, decryptString, importSymKey } from './encstring.js';
import { stretchKey } from './kdf.js';

export const CIPHER_LOGIN = 1;
export const CIPHER_NOTE = 2;

const pick = (o, ...names) => { for (const n of names) if (o && o[n] !== undefined) return o[n]; return undefined; };

export class Vault {
  constructor(deps) {
    this.deps = deps;
    this.userKey = null;
    this.items = [];
    this.skipped = [];
  }

  get unlocked() { return this.userKey !== null; }

  /**
   * Oeffnet mit dem Master-Key (32 Byte aus kdf.js) und dem verschluesselten Kontoschluessel.
   * Ein falsches Passwort zeigt sich hier: das MAC stimmt nicht -> `vault.unlock_failed`.
   * `onRawKey(raw)` (Schritt 2, lock.js) bekommt die 64 Rohbytes des Kontoschluessels, bevor sie genullt werden;
   * der Aufrufer muss damit fertig sein, wenn das Promise der Funktion erfuellt ist (danach sind es Nullen).
   */
  async unlock(masterKey, encryptedAccountKey, { onRawKey } = {}) {
    const stretched = await importSymKey(await stretchKey(masterKey, this.deps), this.deps, { zero: true });
    let raw;
    try {
      raw = await decryptBytes(encryptedAccountKey, stretched, this.deps);
    } catch (e) {
      if (e instanceof VaultError && (e.code === 'vault.enc_mac' || e.code === 'vault.enc_padding')) throw new VaultError('vault.unlock_failed');
      throw e;
    }
    // Aeltere Konten haben einen 32-Byte-Schluessel (AES-CBC ohne MAC, Typ 0); das lesen wir nicht.
    if (raw.length !== 64) throw new VaultError('vault.key_invalid', `account key is ${raw.length} bytes`);
    if (onRawKey) await onRawKey(raw);
    this.userKey = await importSymKey(raw, this.deps, { zero: true });
  }

  /** Oeffnet mit dem schon entschluesselten Kontoschluessel (64 Byte, aus lock.js); `raw` wird dabei genullt. */
  async unlockWithUserKey(raw) {
    if (!(raw instanceof Uint8Array) || raw.length !== 64) throw new VaultError('vault.key_invalid', 'need 64 bytes');
    this.userKey = await importSymKey(raw, this.deps, { zero: true });
  }

  /** Liest die Eintraege aus der Antwort von sync (`ciphers`). Ersetzt `items` und `skipped`. */
  async load(ciphers) {
    if (!this.userKey) throw new VaultError('vault.locked');
    const items = [];
    const skipped = [];
    for (const c of ciphers ?? []) {
      const id = c.id ?? c.Id;
      try {
        const r = await this.#decryptCipher(c);
        if (r.skip) skipped.push({ id, reason: r.skip });
        else items.push(r.item);
      } catch (e) {
        skipped.push({ id, reason: 'error', code: e instanceof VaultError ? e.code : 'vault.enc_malformed' });
      }
    }
    items.sort((a, b) => a.name.localeCompare(b.name));
    this.items = items;
    this.skipped = skipped;
    return items;
  }

  async #decryptCipher(c) {
    const type = pick(c, 'type', 'Type');
    if (pick(c, 'organizationId', 'OrganizationId')) return { skip: 'orgs' }; // TODO step "orgs"
    if (c.data !== undefined && c.data !== null && c.login == null && c.secureNote == null) return { skip: 'blob' };
    if (type !== CIPHER_LOGIN && type !== CIPHER_NOTE) return { skip: 'type' };

    let key = this.userKey;
    const own = pick(c, 'key', 'Key');
    if (own) key = await importSymKey(await decryptBytes(own, this.userKey, this.deps), this.deps, { zero: true });

    const str = async (v) => (v === null || v === undefined || v === '' ? null : decryptString(v, key, this.deps));
    const item = {
      id: pick(c, 'id', 'Id'),
      type: type === CIPHER_LOGIN ? 'login' : 'note',
      name: (await str(c.name)) ?? '',
      notes: await str(c.notes),
      folderId: c.folderId ?? null,
      favorite: !!c.favorite,
      deletedDate: c.deletedDate ?? null,
      revisionDate: c.revisionDate ?? null,
      login: null,
      fields: [],
    };
    if (type === CIPHER_LOGIN) {
      const l = c.login ?? {};
      const uris = [];
      for (const u of l.uris ?? []) {
        const uri = await str(u.uri);
        if (uri) uris.push({ uri, match: u.match ?? null });
      }
      item.login = {
        username: await str(l.username),
        password: await str(l.password),
        totp: await str(l.totp),
        uris,
      };
    }
    for (const f of c.fields ?? []) {
      item.fields.push({ name: (await str(f.name)) ?? '', value: await str(f.value), type: f.type ?? 0 });
    }
    return { item };
  }

  /** Alles loslassen: Schluessel, Eintraege, Uebersprungenes. */
  lock() {
    this.userKey = null;
    this.items = [];
    this.skipped = [];
  }
}
