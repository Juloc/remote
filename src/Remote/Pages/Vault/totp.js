/**
 * Vault: Einmalcodes nach RFC 6238 (TOTP) aus einem base32-Geheimnis oder einer otpauth://-Adresse.
 * Reine Logik ohne DOM, die HMAC macht Web Crypto. Tests mit den Vektoren des RFC: tests/frontend/vault/totp.test.mjs.
 * Nicht unterstuetzt: "steam://" (Steam Guard) -> Fehler `vault.totp_unsupported`.
 */
import { VaultError } from './encstring.js';

const ALGOS = { SHA1: 'SHA-1', SHA256: 'SHA-256', SHA512: 'SHA-512' };
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

/** RFC 4648 base32, Gross/Klein, Leerzeichen und "=" werden ignoriert. */
export function base32decode(text) {
  const s = String(text).replace(/[\s=-]+/g, '').toUpperCase();
  if (!s) throw new VaultError('vault.totp_invalid', 'empty secret');
  let bits = 0, value = 0;
  const out = [];
  for (const ch of s) {
    const i = B32.indexOf(ch);
    if (i < 0) throw new VaultError('vault.totp_invalid', 'base32');
    value = (value << 5) | i;
    bits += 5;
    if (bits >= 8) { bits -= 8; out.push((value >> bits) & 0xff); value &= (1 << bits) - 1; }
  }
  return Uint8Array.from(out);
}

/** Aus dem gespeicherten Text die Einstellungen machen: {secret, digits, period, algorithm}. */
export function parseTotp(input) {
  const text = String(input ?? '').trim();
  const spec = { secret: null, digits: 6, period: 30, algorithm: 'SHA1' };
  if (/^steam:\/\//i.test(text)) throw new VaultError('vault.totp_unsupported', 'steam');
  if (/^otpauth:\/\//i.test(text)) {
    let url;
    try { url = new URL(text); } catch { throw new VaultError('vault.totp_invalid', 'uri'); }
    if (url.hostname.toLowerCase() !== 'totp') throw new VaultError('vault.totp_unsupported', url.hostname);
    const q = url.searchParams;
    spec.secret = base32decode(q.get('secret') ?? '');
    if (q.has('digits')) spec.digits = Number(q.get('digits'));
    if (q.has('period')) spec.period = Number(q.get('period'));
    if (q.has('algorithm')) spec.algorithm = q.get('algorithm').toUpperCase();
  } else {
    spec.secret = base32decode(text);
  }
  if (!ALGOS[spec.algorithm]) throw new VaultError('vault.totp_unsupported', spec.algorithm);
  if (!Number.isInteger(spec.digits) || spec.digits < 6 || spec.digits > 10) throw new VaultError('vault.totp_invalid', 'digits');
  if (!Number.isInteger(spec.period) || spec.period < 1 || spec.period > 3600) throw new VaultError('vault.totp_invalid', 'period');
  return spec;
}

/** Der Code zum Zeitpunkt `nowMs` (Millisekunden); dazu die Sekunden bis zum naechsten. */
export async function totpAt(spec, nowMs, deps) {
  const c = deps?.crypto ?? globalThis.crypto;
  const counter = BigInt(Math.floor(nowMs / 1000 / spec.period));
  const msg = new Uint8Array(8);
  new DataView(msg.buffer).setBigUint64(0, counter);
  const key = await c.subtle.importKey('raw', spec.secret, { name: 'HMAC', hash: ALGOS[spec.algorithm] }, false, ['sign']);
  const mac = new Uint8Array(await c.subtle.sign('HMAC', key, msg));
  const off = mac[mac.length - 1] & 0x0f;
  const bin = ((mac[off] & 0x7f) << 24) | (mac[off + 1] << 16) | (mac[off + 2] << 8) | mac[off + 3];
  const code = String(BigInt(bin) % (10n ** BigInt(spec.digits))).padStart(spec.digits, '0');
  const secondsLeft = spec.period - (Math.floor(nowMs / 1000) % spec.period);
  return { code, secondsLeft, period: spec.period };
}

/** Bequem: Text in, Code aus. */
export async function totpNow(input, nowMs = Date.now(), deps) {
  return totpAt(parseTotp(input), nowMs, deps);
}
