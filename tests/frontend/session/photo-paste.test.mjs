// Photos for the machine: the auto-paste switch and the picture of the device's clipboard (no browser): node --test tests/frontend
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AUTOPASTE_STORE, PASTE_DELAY_MS, loadAutoPaste, saveAutoPaste, afterImage, imageFromClipboardItems, canReadImage } from '../../../src/Remote/Pages/Sessions/photo-paste.js';

const store = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, v), m }; };

test('auto-paste is on until the person turns it off, and is kept under its own key on this device', () => {
  const s = store();
  assert.equal(loadAutoPaste(s), true);
  saveAutoPaste(false, s);
  assert.equal(s.m.get(AUTOPASTE_STORE), '0');
  assert.equal(loadAutoPaste(s), false);
  saveAutoPaste(true, s);
  assert.equal(loadAutoPaste(s), true);
  assert.equal(loadAutoPaste({ getItem() { throw new Error('blocked'); } }), true);          // no storage: the default
  assert.doesNotThrow(() => saveAutoPaste(false, { setItem() { throw new Error('blocked'); } }));
});

test('a picture in the machine clipboard is pasted at once only with the switch on', () => {
  assert.equal(afterImage(true), 'paste');
  assert.equal(afterImage(false), 'keep');
  assert.equal(PASTE_DELAY_MS, 250);
});

test('the first picture of the clipboard items is taken, text and unreadable items are skipped', async () => {
  const blob = { size: 3 };
  const items = [
    { types: ['text/plain'], getType: async () => { throw new Error('no'); } },
    { types: ['image/png'], getType: async () => { throw new Error('unreadable'); } },
    { types: ['text/html', 'image/jpeg'], getType: async (t) => (t === 'image/jpeg' ? blob : null) },
  ];
  assert.deepEqual(await imageFromClipboardItems(items), { type: 'image/jpeg', blob });
  assert.equal(await imageFromClipboardItems([{ types: ['text/plain'] }]), null);
  assert.equal(await imageFromClipboardItems([]), null);
  assert.equal(await imageFromClipboardItems(undefined), null);
});

test('the page reads the clipboard for a picture only on a secure page with the browser\'s read', () => {
  assert.equal(canReadImage({ isSecureContext: true }, { clipboard: { read() {} } }), true);
  assert.equal(canReadImage({ isSecureContext: false }, { clipboard: { read() {} } }), false);
  assert.equal(canReadImage({ isSecureContext: true }, { clipboard: {} }), false);
  assert.equal(canReadImage({ isSecureContext: true }, {}), false);
});
