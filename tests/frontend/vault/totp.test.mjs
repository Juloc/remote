import test from 'node:test';
import assert from 'node:assert/strict';
import { parseTotp, totpAt, totpNow, base32decode } from '../../../src/Remote/Pages/Vault/totp.js';

const b32 = (buf) => { // test-side encoder, independent of the module
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; let bits = '', out = '';
  for (const byte of buf) bits += byte.toString(2).padStart(8, '0');
  for (let i = 0; i < bits.length; i += 5) out += A[parseInt(bits.slice(i, i + 5).padEnd(5, '0'), 2)];
  return out;
};
const seed = { SHA1: Buffer.from('12345678901234567890'), SHA256: Buffer.from('12345678901234567890123456789012'), SHA512: Buffer.from('1234567890123456789012345678901234567890123456789012345678901234') };

// RFC 6238 appendix B, 8 digits
const VECTORS = [
  [59, '94287082', '46119246', '90693936'], [1111111109, '07081804', '68084774', '25091201'],
  [1111111111, '14050471', '67062674', '99943326'], [1234567890, '89005924', '91819424', '93441116'],
  [2000000000, '69279037', '90698825', '38618901'], [20000000000, '65353130', '77737706', '47863826'],
];

test('RFC 6238 appendix B vectors for SHA1, SHA256 and SHA512 (8 digits)', async () => {
  for (const [t, s1, s256, s512] of VECTORS) {
    for (const [algo, want] of [['SHA1', s1], ['SHA256', s256], ['SHA512', s512]]) {
      const r = await totpAt({ secret: seed[algo], digits: 8, period: 30, algorithm: algo }, t * 1000);
      assert.equal(r.code, want, `${algo} at ${t}`);
    }
  }
});

test('otpauth uri: digits, period, algorithm; base32 with spaces, lower case and padding', async () => {
  const uri = `otpauth://totp/Example:me@example.com?secret=${b32(seed.SHA256)}&issuer=Example&algorithm=SHA256&digits=8&period=30`;
  const spec = parseTotp(uri);
  assert.deepEqual({ ...spec, secret: Buffer.from(spec.secret).toString() }, { secret: seed.SHA256.toString(), digits: 8, period: 30, algorithm: 'SHA256' });
  assert.equal((await totpAt(spec, 59000)).code, '46119246');
  const plain = b32(seed.SHA1).toLowerCase().replace(/(.{4})/g, '$1 ') + '====';
  assert.equal((await totpNow(plain, 59000)).code, '287082');
  assert.equal(parseTotp(plain).digits, 6);
});

test('seconds left and a custom period', async () => {
  const spec = parseTotp(`otpauth://totp/x?secret=${b32(seed.SHA1)}&period=60`);
  assert.equal((await totpAt(spec, 59_000)).secondsLeft, 1);
  assert.equal((await totpAt(spec, 60_000)).secondsLeft, 60);
  assert.equal((await totpAt(parseTotp(b32(seed.SHA1)), 31_500)).secondsLeft, 29);
});

test('bad input has clear codes', () => {
  assert.throws(() => parseTotp(''), { code: 'vault.totp_invalid' });
  assert.throws(() => parseTotp('not base32 !'), { code: 'vault.totp_invalid' });
  assert.throws(() => parseTotp('otpauth://totp/x?secret=JBSWY3DP&digits=3'), { code: 'vault.totp_invalid' });
  assert.throws(() => parseTotp('otpauth://totp/x?secret=JBSWY3DP&algorithm=MD5'), { code: 'vault.totp_unsupported' });
  assert.throws(() => parseTotp('otpauth://hotp/x?secret=JBSWY3DP'), { code: 'vault.totp_unsupported' });
  assert.throws(() => parseTotp('steam://JBSWY3DP'), { code: 'vault.totp_unsupported' });
  assert.deepEqual([...base32decode('MFRGG===')], [97, 98, 99]);
});
