/**
 * Vault: Bitwarden "EncString" (Typ 2: AES-256-CBC + HMAC-SHA256) lesen und schreiben, dazu die kleinen
 * Byte-Helfer, die alle Vault-Module teilen. Reine Logik ohne DOM; `crypto` ist die globale Web Crypto
 * (oder wird als `deps.crypto` uebergeben, so laeuft es auch in node und in einer Erweiterung).
 * Entscheidung 8 in docs/DECISIONS.md.
 *
 * Format: "2.<iv>|<ct>|<mac>" (alles base64). mac = HMAC-SHA256(macKey, iv || ct). Das MAC wird vor dem
 * Entschluesseln geprueft (WebCrypto `verify` vergleicht in konstanter Zeit); es wird nichts selbst gerechnet,
 * nur Web Crypto aufgerufen (Regel C-13).
 */

/** Ein Fehler mit stabilem Code (`vault.*`), der Text dazu kommt spaeter aus den Texts. */
export class VaultError extends Error {
  constructor(code, detail) {
    super(detail ? `${code}: ${detail}` : code);
    this.name = 'VaultError';
    this.code = code;
    this.detail = detail || '';
  }
}

const te = new TextEncoder();
const td = new TextDecoder('utf-8', { fatal: true });

export const utf8 = (s) => te.encode(s);
export const fromUtf8 = (b) => td.decode(b);

export function b64decode(s) {
  if (typeof s !== 'string') throw new VaultError('vault.enc_malformed', 'not text');
  // Bitwarden schreibt Standard-base64 mit Auffuellung; url-safe nehmen wir mit an
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function b64encode(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** base64url ohne Auffuellung (Header `Auth-Email`). */
export function b64url(bytes) {
  return b64encode(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function concat(...parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

const subtleOf = (deps) => {
  const c = deps?.crypto ?? globalThis.crypto;
  if (!c?.subtle) throw new VaultError('vault.no_crypto');
  return c;
};

/**
 * Ein symmetrischer Schluessel des Tresors: 64 Byte = 32 Byte AES + 32 Byte HMAC.
 * Die Rohbytes werden als nicht auslesbare CryptoKeys eingelesen und, wenn der Aufrufer es will, genullt.
 */
export class SymKey {
  constructor(enc, mac) { this.enc = enc; this.mac = mac; }
}

export async function importSymKey(raw, deps, { zero = false } = {}) {
  const c = subtleOf(deps);
  if (!(raw instanceof Uint8Array) || raw.length !== 64) throw new VaultError('vault.key_invalid', 'need 64 bytes');
  const enc = await c.subtle.importKey('raw', raw.slice(0, 32), { name: 'AES-CBC' }, false, ['encrypt', 'decrypt']);
  const mac = await c.subtle.importKey('raw', raw.slice(32), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
  if (zero) raw.fill(0);
  return new SymKey(enc, mac);
}

/** Zerlegt eine EncString. Nur Typ 2 ist unterstuetzt; alles andere ist ein klarer Fehler. */
export function parseEncString(str) {
  if (typeof str !== 'string') throw new VaultError('vault.enc_malformed', 'not text');
  const dot = str.indexOf('.');
  const type = dot > 0 ? Number(str.slice(0, dot)) : NaN;
  if (!Number.isInteger(type)) throw new VaultError('vault.enc_malformed', 'no type');
  if (type !== 2) {
    // Typ 0/1 (Altformate ohne MAC) werden nie geschrieben und nie gelesen. Typ 4/6 (RSA) kommen nur bei
    // Organisations-Eintraegen vor. TODO step "orgs": Organisationsschluessel (RSA-OAEP) entschluesseln.
    throw new VaultError('vault.enc_unsupported', `type ${type}`);
  }
  const parts = str.slice(dot + 1).split('|');
  if (parts.length !== 3) throw new VaultError('vault.enc_malformed', 'parts');
  let iv, ct, mac;
  try { [iv, ct, mac] = parts.map(b64decode); } catch { throw new VaultError('vault.enc_malformed', 'base64'); }
  if (iv.length !== 16 || mac.length !== 32 || ct.length === 0 || ct.length % 16 !== 0) {
    throw new VaultError('vault.enc_malformed', 'lengths');
  }
  return { type, iv, ct, mac };
}

/** Entschluesselt zu Bytes. Falsches MAC (falscher Schluessel oder veraenderte Daten) -> `vault.enc_mac`. */
export async function decryptBytes(str, key, deps) {
  const c = subtleOf(deps);
  const { iv, ct, mac } = parseEncString(str);
  const ok = await c.subtle.verify('HMAC', key.mac, mac, concat(iv, ct));
  if (!ok) throw new VaultError('vault.enc_mac');
  try {
    return new Uint8Array(await c.subtle.decrypt({ name: 'AES-CBC', iv }, key.enc, ct));
  } catch {
    throw new VaultError('vault.enc_padding');
  }
}

export async function decryptString(str, key, deps) {
  const bytes = await decryptBytes(str, key, deps);
  try { return fromUtf8(bytes); } catch { throw new VaultError('vault.enc_utf8'); }
}

/** Verschluesselt zu "2.iv|ct|mac". `deps.iv` (16 Byte) nur fuer Tests; sonst ein neuer Zufalls-IV. */
export async function encryptBytes(bytes, key, deps) {
  const c = subtleOf(deps);
  const iv = deps?.iv ?? c.getRandomValues(new Uint8Array(16));
  const ct = new Uint8Array(await c.subtle.encrypt({ name: 'AES-CBC', iv }, key.enc, bytes));
  const mac = new Uint8Array(await c.subtle.sign('HMAC', key.mac, concat(iv, ct)));
  return `2.${b64encode(iv)}|${b64encode(ct)}|${b64encode(mac)}`;
}

export const encryptString = (text, key, deps) => encryptBytes(utf8(text), key, deps);
