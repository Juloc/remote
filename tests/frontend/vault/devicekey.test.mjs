import test from 'node:test';
import assert from 'node:assert/strict';
import { DeviceKey } from '../../../src/Remote/Pages/Vault/devicekey.js';
import { b64decode } from '../../../src/Remote/Pages/Vault/encstring.js';

test('wrap and unwrap round trip; the key is created once, never extractable, and gone after forget', async () => {
  const keyStore = new Map();
  const dk = new DeviceKey({ keyStore: { get: async (n) => keyStore.get(n), put: async (n, k) => { keyStore.set(n, k); }, delete: async (n) => { keyStore.delete(n); } } });
  assert.equal(await dk.exists(), false);
  const data = new Uint8Array(64).map((_, i) => i);
  const w = await dk.wrap(data);
  assert.equal(b64decode(w).length, 12 + 64 + 16); // iv | ct | tag
  assert.deepEqual([...await dk.unwrap(w)], [...data]);
  assert.notEqual(await dk.wrap(data), w); // a new iv every time

  const key = keyStore.get('device');
  assert.equal(key.extractable, false);
  assert.equal(key.algorithm.name, 'AES-GCM');
  await assert.rejects(crypto.subtle.exportKey('raw', key));

  await dk.forget();
  await assert.rejects(dk.unwrap(w), { code: 'vault.device_key_missing' });
  assert.equal(keyStore.size, 0); // unwrap never creates a key
});

test('another device key cannot read a wrapped value, and a damaged text is refused', async () => {
  const mk = () => { const m = new Map(); return new DeviceKey({ keyStore: { get: async (n) => m.get(n), put: async (n, k) => { m.set(n, k); }, delete: async (n) => { m.delete(n); } } }); };
  const a = mk(), b = mk();
  const w = await a.wrap(Uint8Array.of(1, 2, 3));
  await b.wrap(Uint8Array.of(9)); // b has a key of its own now
  await assert.rejects(b.unwrap(w), { code: 'vault.device_key_invalid' });
  await assert.rejects(a.unwrap('AAAA'), { code: 'vault.device_key_invalid' });
  await assert.rejects(a.unwrap('%%%'), { code: 'vault.device_key_invalid' });
});
