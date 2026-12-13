// Which parts of the session frame a terminal and a picture get (no browser): node --test tests/frontend
import test from 'node:test';
import assert from 'node:assert/strict';
import { bandParts, terminalMenuKeys, MAX_MENU_ROWS, bandMenus, connectionMenuKeys, keysMenuKeys, phoneSheetKeys, zoomState, ZOOM_PRESETS, volumeToGain, nearestVolume, loadVolume, saveVolume, touchModeRow } from '../../../src/Remote/Pages/Sessions/session-parts.js';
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
  assert.deepEqual(terminalMenuKeys({ vault: true }), ['copy', 'paste', 'newTab', 'closeTab', 'files', 'reconnect', 'fullscreen', 'fontSmaller', 'fontLarger', 'fontReset', 'search', 'openUrl', 'vault', 'disconnect']);
  assert.deepEqual(terminalMenuKeys({ vault: false, fullscreen: false }), ['copy', 'paste', 'newTab', 'closeTab', 'files', 'reconnect', 'fontSmaller', 'fontLarger', 'fontReset', 'search', 'openUrl', 'disconnect']);
  assert.ok(terminalMenuKeys({ vault: true }).length <= MAX_MENU_ROWS);
});
test('the info line of a terminal is the latency only, with no fps', () => {
  assert.equal(connText({ fps: 60, ms: 35.4, kbps: 100 }, String, { terminal: true }), '35 ms');
  assert.equal(connText({ fps: 0, ms: null }, String, { terminal: true, phone: true }), '– ms');
  assert.equal(connText({ fps: 60, ms: 35, kbps: 0 }, String, { phone: true }), '35 ms · 60 fps');
});

test('the PC band has the same menus in order; a picture with an agent adds Windows, RDP adds Sound, a terminal has neither', () => {
  assert.deepEqual(bandMenus({ kind: 'rdp', machine: true }), ['connection', 'keys', 'combos', 'view', 'windows', 'sound', 'clip']);
  assert.deepEqual(bandMenus({ kind: 'rdp' }), ['connection', 'keys', 'combos', 'view', 'sound', 'clip']);
  assert.deepEqual(bandMenus({ kind: 'vnc', machine: true }), ['connection', 'keys', 'combos', 'view', 'windows', 'clip']);
  assert.deepEqual(bandMenus({ kind: 'ssh', machine: true }), ['connection', 'keys', 'combos', 'view', 'clip']);
});
test('the connection menu: the terminal has Open address, both have Back and Disconnect, the vault only with a vault', () => {
  assert.deepEqual(connectionMenuKeys({ kind: 'rdp', vault: true }), ['reconnect', 'fullscreen', 'extra', 'popout', 'diagAudio', 'diagClip', 'vault', 'back', 'disconnect']);
  assert.ok(connectionMenuKeys({ kind: 'rdp', own: true }).includes('pinback') && !connectionMenuKeys({ kind: 'rdp', own: true }).includes('popout'));
  assert.deepEqual(connectionMenuKeys({ kind: 'ssh' }), ['reconnect', 'fullscreen', 'openUrl', 'back', 'disconnect']);
});
test('the keys menu: the picture has Win, Ctrl+Alt+Del and the Win hold key, the terminal has not; 12 F keys', () => {
  const p = keysMenuKeys({ kind: 'rdp' }), s = keysMenuKeys({ kind: 'ssh' });
  assert.deepEqual(p.keys.map((k) => k[1]), ['esc', 'tab', 'shift+tab', 'win', 'ctrl+alt+delete']);
  assert.deepEqual(p.holds, ['ctrl', 'alt', 'shift', 'super']);
  assert.deepEqual(s.keys.map((k) => k[1]), ['esc', 'tab', 'shift+tab']);
  assert.deepEqual(s.holds, ['ctrl', 'alt', 'shift']);
  assert.equal(p.fkeys.length, 12);
  assert.deepEqual(p.nav.map((k) => k[1]).slice(4), ['enter', 'backspace', 'delete', 'home', 'end', 'pageup', 'pagedown']);
});
test('the phone sheet: the rows in order by kind, no sections', () => {
  assert.deepEqual(phoneSheetKeys({ kind: 'rdp', vault: true }), ['reconnect', 'fullscreen', 'extra', 'sound', 'volume', 'mic', 'performance', 'resolution', 'dispSize', 'frameRate', 'perfLine', 'touchMode', 'touchSettings', 'keyboardFollows', 'keyboardMode', 'autoKb', 'diagAudio', 'diagClip', 'vault', 'disconnect']);
  assert.deepEqual(phoneSheetKeys({ kind: 'vnc' }), ['reconnect', 'fullscreen', 'extra', 'resolution', 'dispSize', 'frameRate', 'perfLine', 'touchMode', 'touchSettings', 'keyboardFollows', 'keyboardMode', 'autoKb', 'diagAudio', 'diagClip', 'disconnect']);
  assert.deepEqual(phoneSheetKeys({ kind: 'ssh', vault: true }), ['copy', 'paste', 'newTab', 'closeTab', 'files', 'reconnect', 'fullscreen', 'fontSmaller', 'fontLarger', 'fontReset', 'search', 'openUrl', 'vault', 'disconnect']);
});
test('volume to gain: percent of the list is 0 to 1, a bad value is full; the nearest entry; kept on the device', () => {
  assert.deepEqual([100, 75, 50, 25, 0].map(volumeToGain), [1, 0.75, 0.5, 0.25, 0]);
  assert.equal(volumeToGain(250), 1); assert.equal(volumeToGain(-3), 0); assert.equal(volumeToGain('x'), 1);
  assert.equal(nearestVolume(0.7), 75); assert.equal(nearestVolume(0.01), 0);
  const m = new Map(); const st = { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, v) };
  assert.equal(loadVolume(st), 100); saveVolume(st, 50); assert.equal(loadVolume(st), 50); m.set('rs.volume', '33'); assert.equal(loadVolume(st), 100);
});
test('zoom presets: 75 to 200, the near one is checked; a fixed resolution greys everything and checks nothing', () => {
  assert.deepEqual(ZOOM_PRESETS, [75, 100, 125, 150, 200]);
  const z = zoomState({ percent: 101, fixed: false });
  assert.deepEqual(z.presets.filter((p) => p.checked).map((p) => p.pct), [100]);
  assert.ok(z.presets.every((p) => !p.disabled) && !z.stepsDisabled);
  const f = zoomState({ percent: 100, fixed: true });
  assert.ok(f.presets.every((p) => p.disabled && !p.checked) && f.stepsDisabled && f.fixed);
});
test('the touch-mode value row: tablet, mouse, pad; an unknown mode shows tablet', () => {
  const label = (k) => 'L:' + k;
  const r = touchModeRow('pad', label);
  assert.equal(r.value, 'L:touch.modePad');
  assert.deepEqual(r.items.map((i) => [i.id, i.checked]), [['tablet', false], ['direct', false], ['pad', true]]);
  assert.equal(touchModeRow('nonsense', label).items.find((i) => i.checked).id, 'tablet');
});
