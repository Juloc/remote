import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { importSymKey, parseEncString, decryptString, decryptBytes, encryptString } from '../../../src/Remote/Pages/Vault/encstring.js';
import { encString, decEString } from './helpers.mjs';

const enc = randomBytes(32), mac = randomBytes(32);
const key = () => importSymKey(new Uint8Array(Buffer.concat([enc, mac])));

test('decrypts a type 2 string made with node:crypto', async () => {
  const s = encString('Grüße, wörld', enc, mac);
  assert.equal(await decryptString(s, await key()), 'Grüße, wörld');
});

test('encrypt produces type 2 that node:crypto can read, with a valid mac', async () => {
  const iv = randomBytes(16);
  const s = await encryptString('geheim', await key(), { iv: new Uint8Array(iv) });
  assert.equal(s, encString('geheim', enc, mac, iv));
  assert.equal(decEString(s, enc).toString(), 'geheim');
  const fresh = await encryptString('geheim', await key());
  assert.notEqual(fresh, s); // new random iv
  assert.equal(await decryptString(fresh, await key()), 'geheim');
});

test('a wrong mac or a changed byte is refused before anything is decrypted', async () => {
  const k = await key();
  const s = encString('x', enc, mac);
  const [iv, ct, m] = s.slice(2).split('|');
  const flip = (b64) => { const b = Buffer.from(b64, 'base64'); b[0] ^= 1; return b.toString('base64'); };
  for (const bad of [`2.${flip(iv)}|${ct}|${m}`, `2.${iv}|${flip(ct)}|${m}`, `2.${iv}|${ct}|${flip(m)}`]) {
    await assert.rejects(decryptBytes(bad, k), { code: 'vault.enc_mac' });
  }
  const other = await importSymKey(new Uint8Array(randomBytes(64)));
  await assert.rejects(decryptBytes(s, other), { code: 'vault.enc_mac' });
});

test('other types are refused with a clear code', () => {
  assert.throws(() => parseEncString('0.AAAAAAAAAAAAAAAAAAAAAA==|AAAAAAAAAAAAAAAAAAAAAA=='), { code: 'vault.enc_unsupported' });
  assert.throws(() => parseEncString('4.AAAA'), { code: 'vault.enc_unsupported' });
  assert.throws(() => parseEncString('6.AAAA|BBBB'), { code: 'vault.enc_unsupported' });
});

test('malformed strings are refused', () => {
  for (const bad of ['', 'x', '2.', '2.a|b', '2.!!!|??|**', `2.${Buffer.alloc(15).toString('base64')}|${Buffer.alloc(16).toString('base64')}|${Buffer.alloc(32).toString('base64')}`, null, 5]) {
    assert.throws(() => parseEncString(bad), { code: /vault\.enc_/ });
  }
});

test('a key must be 64 bytes', async () => {
  await assert.rejects(importSymKey(new Uint8Array(32)), { code: 'vault.key_invalid' });
});
