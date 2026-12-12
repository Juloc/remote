// The rules of what the session's menu sets (no browser): node --test tests/frontend
import test from 'node:test';
import assert from 'node:assert/strict';
import { RESOLUTIONS, settingsOf, patchOf, needsReconnect, resolutionEntries } from '../../../src/Remote/Pages/Sessions/session-settings.js';

const id = '5b0f7a62-0000-4000-8000-000000000001';

test('a terminal has no session settings, a desktop (RDP) all, a screen (VNC) no sound and no speed', () => {
  assert.deepEqual(settingsOf('ssh'), { sound: false, performance: false, resolution: false, frameRate: false });
  assert.deepEqual(settingsOf('rdp'), { sound: true, performance: true, resolution: true, frameRate: true });
  assert.deepEqual(settingsOf('vnc'), { sound: false, performance: false, resolution: true, frameRate: true });
});

test('the request holds only the changed field and refuses what the kind does not have', () => {
  assert.deepEqual(patchOf('rdp', id, 'sound', false), { connection: id, sound: false });
  assert.deepEqual(patchOf('rdp', id, 'performance', true), { connection: id, performance: true });
  assert.deepEqual(patchOf('vnc', id, 'resolution', '1920x1080'), { connection: id, resolution: '1920x1080' });
  assert.equal(patchOf('vnc', id, 'sound', true), null);
  assert.equal(patchOf('ssh', id, 'resolution', ''), null);
  assert.equal(patchOf('rdp', id, 'resolution', '10x10'), null);
  assert.equal(patchOf('rdp', id, 'sound', 'yes'), null);
  assert.equal(patchOf('rdp', '', 'sound', true), null);
});

test('only what is fixed at connect needs a reconnect', () => {
  const was = { sound: false, performance: false };
  assert.equal(needsReconnect('sound', true, was), true);          // the machine sent no sound
  assert.equal(needsReconnect('sound', false, was), false);
  assert.equal(needsReconnect('sound', true, { sound: true, performance: false }), false);
  assert.equal(needsReconnect('sound', false, { sound: true, performance: false }), false);   // the page just stops playing
  assert.equal(needsReconnect('performance', true, was), true);
  assert.equal(needsReconnect('performance', false, was), false);   // back to what the connection runs with
  assert.equal(needsReconnect('resolution', '1920x1080', was), false);   // asked of the machine at once
});

test('the resolution entries mark the current one; empty is like the window', () => {
  const e = resolutionEntries('', (v) => v || 'window');
  assert.equal(e.length, RESOLUTIONS.length);
  assert.deepEqual(e.filter((x) => x.checked).map((x) => x.value), ['']);
  assert.deepEqual(resolutionEntries('1600x900', (v) => v).filter((x) => x.checked).map((x) => x.value), ['1600x900']);
  assert.deepEqual(resolutionEntries(undefined, (v) => v).filter((x) => x.checked).map((x) => x.value), ['']);
});
