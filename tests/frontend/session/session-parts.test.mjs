// Which parts of the session frame a terminal and a picture get (no browser): node --test tests/frontend
import test from 'node:test';
import assert from 'node:assert/strict';
import { bandParts, zoomState, ZOOM_PRESETS, volumeToGain, nearestVolume, loadVolume, saveVolume } from '../../../src/Remote/Pages/Sessions/session-parts.js';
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
test('the info line of a terminal is the latency only, with no fps', () => {
  assert.equal(connText({ fps: 60, ms: 35.4, kbps: 100 }, String, { terminal: true }), '35 ms');
  assert.equal(connText({ fps: 0, ms: null }, String, { terminal: true, phone: true }), '– ms');
  assert.equal(connText({ fps: 60, ms: 35, kbps: 0 }, String, { phone: true }), '35 ms · 60 fps');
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
