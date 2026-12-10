import test from 'node:test';
import assert from 'node:assert/strict';
import { typeMessages, keysymOf, typable, typedText, MAX_TYPE_CHARS, OUT_UNICODE, OUT_KEYSYM } from '../../../src/Remote/Pages/Vault/vault-type.js';

const TEXT = '^4´`~äÖß€';           // the dead keys of a German keyboard, umlauts, the euro sign
const hex = (b) => Buffer.from(b).toString('hex');

test('RDP: one unicode event per character and never a scancode, so no dead key waits for the next letter', () => {
  const m = typeMessages(TEXT);
  assert.equal(m.length, [...TEXT].length);
  assert.ok(m.every((b) => b.length === 3 && b[0] === OUT_UNICODE), 'only message 6 (unicode), no message 5 (key)');
  assert.deepEqual(m.map(hex), ['06005e', '060034', '0600b4', '060060', '06007e', '0600e4', '0600d6', '0600df', '0620ac']);
});

test('RDP: a character outside the basic plane is two UTF-16 units', () => {
  assert.deepEqual(typeMessages('a😀').map(hex), ['060061', '06d83d', '06de00']);
});

test('VNC: the keysym of the character, down then up; Latin-1 as it is, the rest 0x01000000 plus the code point', () => {
  const m = typeMessages(TEXT, { keysyms: true });
  assert.equal(m.length, [...TEXT].length * 2);
  assert.ok(m.every((b) => b.length === 6 && b[0] === OUT_KEYSYM));
  const syms = [];
  for (let i = 0; i < m.length; i += 2) {
    const dv = (b) => new DataView(b.buffer, b.byteOffset);
    assert.equal(m[i][5], 1); assert.equal(m[i + 1][5], 0);
    assert.equal(dv(m[i]).getUint32(1), dv(m[i + 1]).getUint32(1));
    syms.push(dv(m[i]).getUint32(1));
  }
  assert.deepEqual(syms, [0x5e, 0x34, 0xb4, 0x60, 0x7e, 0xe4, 0xd6, 0xdf, 0x010020ac]);
});

test('control characters are not typed, a long text is cut', () => {
  assert.equal(keysymOf(0x0a), 0); assert.equal(keysymOf(0x09), 0); assert.equal(keysymOf(0x7f), 0); assert.equal(keysymOf(0x85), 0);
  assert.deepEqual(typable('a\nb\tc').chars, ['a', 'b', 'c']);
  const long = typable('x'.repeat(MAX_TYPE_CHARS + 5));
  assert.equal(long.chars.length, MAX_TYPE_CHARS); assert.equal(long.cut, true);
  assert.deepEqual(typeMessages(''), []);
});

test('typedText: a text with a control character or over the cap is refused whole, never typed in part (SSH would run it as commands)', () => {
  assert.equal(typedText('p^4´`~äÖß€'), 'p^4´`~äÖß€');
  assert.equal(typedText('x'.repeat(MAX_TYPE_CHARS)), 'x'.repeat(MAX_TYPE_CHARS));
  for (const bad of ['pw\nrm -rf /', 'pw\r', 'pw\x1b[A', 'pw\ttab', 'a\x00b', 'a\x7fb', 'a\u0085b', 'lone\ud800surrogate', 'x'.repeat(MAX_TYPE_CHARS + 1)]) {
    assert.equal(typedText(bad), null, JSON.stringify(bad.slice(0, 12)));
  }
  // the old filter alone would have typed "pwrm -rf /": the filter drops the newline, the rest goes in
  assert.equal(typable('pw\nrm -rf /').chars.join(''), 'pwrm -rf /');
  assert.equal(typedText(''), '');
});
