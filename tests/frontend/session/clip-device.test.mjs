// The size of a picture of the machine is read from its header before it is decoded (no browser): node --test tests/frontend
import { test } from 'node:test';
import assert from 'node:assert/strict';

globalThis.document = globalThis.document || { querySelector: () => null, documentElement: { lang: 'en' }, body: {} };
const { bmpSize, MAX_PIXELS, pngFromBytes } = await import('../../../src/Remote/Pages/Sessions/clip-device.js');

function bmp(width, height, head = 40) {
  const b = new Uint8Array(54); const v = new DataView(b.buffer);
  b[0] = 0x42; b[1] = 0x4d; v.setUint32(14, head, true);
  if (head === 12) { v.setUint16(18, width, true); v.setUint16(20, height, true); } else { v.setInt32(18, width, true); v.setInt32(22, height, true); }
  return b;
}

test('bmpSize reads width and height (also a top-down bitmap and the old header) and refuses what is no bmp', () => {
  assert.deepEqual(bmpSize(bmp(640, 480)), { width: 640, height: 480 });
  assert.deepEqual(bmpSize(bmp(640, -480)), { width: 640, height: 480 });
  assert.deepEqual(bmpSize(bmp(32, 16, 12)), { width: 32, height: 16 });
  assert.equal(bmpSize(new Uint8Array([1, 2, 3])), null);
  assert.equal(bmpSize(new Uint8Array(60)), null);
});

test('a picture above the pixel limit is refused before anything is decoded', async () => {
  globalThis.createImageBitmap = () => { throw new Error('decoded'); };
  await assert.rejects(() => pngFromBytes(bmp(20000, 20000), 2), (e) => e.message !== 'decoded');
  assert.ok(20000 * 20000 > MAX_PIXELS);
});
