// Which parts of the session frame a terminal and a picture get (no browser): node --test tests/frontend
import test from 'node:test';
import assert from 'node:assert/strict';
import { bandParts, terminalMenuKeys, MAX_MENU_ROWS } from '../../../src/Remote/Pages/Sessions/session-parts.js';
import { connText } from '../../../src/Remote/Pages/Sessions/info.js';

test('a terminal has no frame rate, zoom, sound or keys panel; the clipboard it has', () => {
  assert.deepEqual(bandParts({ kind: 'ssh' }), { fps: false, zoom: false, sound: false, keysPanel: false, clip: true, taskbar: false, load: false });
});
test('a picture keeps all its parts', () => {
  for (const kind of ['rdp', 'vnc']) assert.deepEqual(bandParts({ kind }), { fps: true, zoom: true, sound: true, keysPanel: true, clip: true, taskbar: false, load: false });
});
test('taskbar and load bars only with a machine, for a terminal too', () => {
  assert.equal(bandParts({ kind: 'ssh', machine: true }).taskbar, true);
  assert.equal(bandParts({ kind: 'ssh', machine: true }).load, true);
  assert.equal(bandParts({ kind: 'rdp', machine: false }).load, false);
});
test('the terminal menu: the named rows in order, at most 8', () => {
  assert.deepEqual(terminalMenuKeys({ vault: true }), ['reconnect', 'fullscreen', 'fontSmaller', 'fontLarger', 'search', 'openUrl', 'vault', 'disconnect']);
  assert.deepEqual(terminalMenuKeys({ vault: false, fullscreen: false }), ['reconnect', 'fontSmaller', 'fontLarger', 'search', 'openUrl', 'disconnect']);
  assert.ok(terminalMenuKeys({ vault: true }).length <= MAX_MENU_ROWS);
});
test('the info line of a terminal is the latency only, with no fps', () => {
  assert.equal(connText({ fps: 60, ms: 35.4, kbps: 100 }, String, { terminal: true }), '35 ms');
  assert.equal(connText({ fps: 0, ms: null }, String, { terminal: true, phone: true }), '– ms');
  assert.equal(connText({ fps: 60, ms: 35, kbps: 0 }, String, { phone: true }), '35 ms · 60 fps');
});
