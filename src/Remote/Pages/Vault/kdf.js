/**
 * Vault: aus Passwort und E-Mail den Master-Key, den Login-Hash und den gestreckten Schluessel.
 * Reine Logik ohne DOM. Verifiziert gegen Bitwarden sdk-internal (crates/bitwarden-crypto: kdf.rs,
 * master_key.rs, util.rs) und gegen dessen Testvektoren (siehe tests/frontend/vault/kdf.test.mjs).
 *
 *  - PBKDF2-SHA256: Salt = E-Mail (getrimmt, klein), 32 Byte.
 *  - Argon2id (v1.3): Salt = SHA-256(E-Mail getrimmt, klein), Speicher = MiB * 1024 KiB, 32 Byte; vendored
 *    hash-wasm (Entscheidung 7), erst beim ersten Bedarf geladen.
 *  - Login-Hash = base64(PBKDF2-SHA256(Passwort = Master-Key, Salt = Master-Passwort, 1 Runde, 32 Byte)).
 *  - Gestreckter Schluessel = HKDF-Expand(Master-Key, "enc", 32) || HKDF-Expand(Master-Key, "mac", 32).
 */
import { VaultError, utf8, b64encode, concat } from './encstring.js';

export const KDF_PBKDF2 = 0;
export const KDF_ARGON2ID = 1;

// Grenzen fuer Werte, die der Server liefert (prelogin). Unten: ein feindlicher oder gehackter Server soll den Schluessel nicht
// schwaechen koennen, um ein Masterpasswort leichter zu knacken. Das sind unsere eigenen Grenzen, nicht die von Bitwarden.
// PBKDF2 darf nicht unter 100000 (Argon2id: 2 Runden, 16 MiB): aeltere
// Vaultwarden-Konten haben noch genau diese Zahl, und der Besitzer darf nicht ausgesperrt werden; 600000 (der heutige Standard)
// waere eine Sperre fuer ihn. Oben: der Browser wird vor absurden Werten geschuetzt (Speicher, Zeit).
const LIMITS = {
  pbkdf2: { min: 100_000, max: 10_000_000 },
  argon: { iterMin: 2, iterMax: 64, memMin: 16, memMax: 1024, parMin: 1, parMax: 16 },
};

/** Nimmt die Antwort von /identity/accounts/prelogin (beide Schreibweisen) und macht daraus einheitliche Werte. */
export function kdfParams(prelogin) {
  const s = prelogin?.kdfSettings ?? {};
  const pick = (a, b) => (a ?? b);
  const kdf = pick(prelogin?.kdf ?? prelogin?.Kdf, s.kdfType);
  const iterations = pick(prelogin?.kdfIterations ?? prelogin?.KdfIterations, s.iterations);
  const memory = pick(prelogin?.kdfMemory ?? prelogin?.KdfMemory, s.memory);
  const parallelism = pick(prelogin?.kdfParallelism ?? prelogin?.KdfParallelism, s.parallelism);
  if (kdf === KDF_PBKDF2 || kdf === undefined || kdf === null) {
    // Aeltere Server lassen `kdf` weg, wenn es PBKDF2 ist
    return checkParams({ kdf: KDF_PBKDF2, iterations: iterations ?? 600000 });
  }
  return checkParams({ kdf, iterations, memory, parallelism });
}

function checkParams(p) {
  const bad = (why) => { throw new VaultError('vault.kdf_params', why); };
  const int = (n) => Number.isInteger(n);
  if (p.kdf === KDF_PBKDF2) {
    if (!int(p.iterations) || p.iterations < LIMITS.pbkdf2.min || p.iterations > LIMITS.pbkdf2.max) bad('pbkdf2 iterations');
  } else if (p.kdf === KDF_ARGON2ID) {
    const L = LIMITS.argon;
    if (!int(p.iterations) || p.iterations < L.iterMin || p.iterations > L.iterMax) bad('argon2 iterations');
    if (!int(p.memory) || p.memory < L.memMin || p.memory > L.memMax) bad('argon2 memory');
    if (!int(p.parallelism) || p.parallelism < L.parMin || p.parallelism > L.parMax) bad('argon2 parallelism');
  } else {
    bad(`kdf type ${p.kdf}`);
  }
  return p;
}

/**
 * Ist `now` schwaecher als `last`, die Werte, mit denen dieses Konto zuletzt erfolgreich entsperrt wurde (oder undefined)? Argon2id nach PBKDF2 ist
 * nicht schwaecher, PBKDF2 nach Argon2id schon; bei gleicher Art zaehlen Runden und (Argon2id) Speicher. Die Parallelitaet zaehlt nicht mit.
 */
export function kdfWeaker(now, last) {
  if (!last || (last.kdf !== KDF_PBKDF2 && last.kdf !== KDF_ARGON2ID) || !Number.isInteger(last.iterations)) return false;
  if (last.kdf === KDF_ARGON2ID && now.kdf !== KDF_ARGON2ID) return true;
  if (now.kdf !== last.kdf) return false;
  if (now.iterations < last.iterations) return true;
  return now.kdf === KDF_ARGON2ID && Number.isInteger(last.memory) && now.memory < last.memory;
}

const cryptoOf = (deps) => {
  const c = deps?.crypto ?? globalThis.crypto;
  if (!c?.subtle) throw new VaultError('vault.no_crypto');
  return c;
};

export const normalizeEmail = (email) => String(email).trim().toLowerCase();

/** Der Ursprung (Schema, Host, Port ohne den Standardport, klein) eines Servers; kein gueltiger http(s)-Ursprung: `vault.base_url`. */
export function normalizeOrigin(url) {
  let u;
  try { u = new URL(String(url ?? '').trim()); } catch { throw new VaultError('vault.base_url'); }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new VaultError('vault.base_url');
  return u.origin;
}

let argon2Loaded = null;

/** Laedt die vendored hash-wasm-Argon2 erst bei Bedarf. In node liefert der Import `exports`, im Browser `globalThis.hashwasm`. */
export function loadArgon2() {
  argon2Loaded ??= import('./argon2.umd.min.js').then((m) => {
    const lib = m.argon2id ? m : (m.default?.argon2id ? m.default : globalThis.hashwasm);
    if (!lib?.argon2id) throw new VaultError('vault.argon2_missing');
    return lib.argon2id;
  }).catch((e) => { argon2Loaded = null; throw e instanceof VaultError ? e : new VaultError('vault.argon2_missing', String(e?.message ?? e)); });
  return argon2Loaded;
}

async function pbkdf2(secretBytes, saltBytes, iterations, deps) {
  const c = cryptoOf(deps);
  const key = await c.subtle.importKey('raw', secretBytes, 'PBKDF2', false, ['deriveBits']);
  const bits = await c.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: saltBytes, iterations }, key, 256);
  return new Uint8Array(bits);
}

/** Master-Key (32 Byte) aus Passwort, E-Mail und den Werten von `kdfParams`. */
export async function deriveMasterKey(password, email, params, deps) {
  const p = checkParams(params);
  const c = cryptoOf(deps);
  const mail = utf8(normalizeEmail(email));
  if (p.kdf === KDF_PBKDF2) return pbkdf2(utf8(password), mail, p.iterations, deps);
  const salt = new Uint8Array(await c.subtle.digest('SHA-256', mail));
  const argon2id = deps?.argon2id ?? await loadArgon2();
  const out = await argon2id({
    password: utf8(password), salt, iterations: p.iterations, memorySize: p.memory * 1024,
    parallelism: p.parallelism, hashLength: 32, outputType: 'binary',
  });
  return new Uint8Array(out);
}

/** Der Hash, den der Server beim Login als "password" bekommt (base64). Das Master-Passwort selbst verlaesst den Browser nie. */
export async function masterPasswordHash(masterKey, password, deps) {
  return b64encode(await pbkdf2(masterKey, utf8(password), 1, deps));
}

/**
 * HKDF-Expand (RFC 5869) ohne Extract, wie Bitwarden es nutzt. Das ist eine Zusammensetzung aus HMAC-SHA256
 * (Web Crypto), keine neue Primitive: T(i) = HMAC(prk, T(i-1) || info || i).
 */
export async function hkdfExpand(prk, info, length, deps) {
  if (length > 255 * 32) throw new VaultError('vault.kdf_params', 'hkdf length');
  const c = cryptoOf(deps);
  const key = await c.subtle.importKey('raw', prk, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const infoBytes = typeof info === 'string' ? utf8(info) : info;
  const blocks = [];
  let prev = new Uint8Array(0);
  for (let i = 1; blocks.length * 32 < length; i++) {
    prev = new Uint8Array(await c.subtle.sign('HMAC', key, concat(prev, infoBytes, Uint8Array.of(i))));
    blocks.push(prev);
  }
  return concat(...blocks).slice(0, length);
}

/** 64 Byte (enc | mac) aus dem Master-Key; damit wird der `Key` des Kontos entschluesselt. */
export async function stretchKey(masterKey, deps) {
  if (masterKey.length !== 32) throw new VaultError('vault.key_invalid', 'master key must be 32 bytes');
  return concat(await hkdfExpand(masterKey, 'enc', 32, deps), await hkdfExpand(masterKey, 'mac', 32, deps));
}
