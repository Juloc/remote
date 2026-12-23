// What feeds the history and what the one paste does (no browser): node --test tests/frontend.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createClipHistory } from '../../../src/Remote/Pages/Sessions/clip-history.js';
import { createClipWire, ECHO_MS } from '../../../src/Remote/Pages/Sessions/clip-wire.js';

function make({ kind = 'rdp', target = { kind: 'picture', conn: 'c1' }, offered = () => true, uploaded = ['/home/a b.png'] } = {}) {
  const history = createClipHistory(), log = [], on = { now: 1000, target };
  const wire = createClipWire({
    history, conn: 'c1', name: 'Büro', kind, now: () => on.now, say: (why) => log.push(['say', why]), ask: (text, run) => { log.push(['ask', text]); on.run = run; }, thumbnail: async () => new Blob(['p'], { type: 'image/png' }),
    actions: {
      target: () => on.target, type: (t) => log.push(['type', t]), clipboard: (t) => { log.push(['clipboard', t]); return 'sent'; }, pasteKey: () => log.push(['key']),
      image: (blob, name) => log.push(['image', name]), offered, upload: async (blob, name) => { log.push(['upload', name]); return uploaded; },
    },
  });
  return { history, wire, log, on };
}
const png = () => new Blob(['x'], { type: 'image/png' });

test('the machine and the device feed the history with their source; what was just sent is no copy of the machine', async () => {
  const { history, wire, on } = make();
  await wire.machineText('from machine'); await wire.deviceText('from device');
  await wire.machineText('from device');
  await wire.machineImage(png()); await wire.deviceImage(png(), 'a.png');
  await wire.machineFiles([{ name: 'a.txt', size: 3 }, { name: 'dir/b', size: 4 }], 7);
  assert.deepEqual(history.list().map((e) => [e.kind, e.from.kind, e.from.name, e.name || e.text]), [['files', 'rdp', 'Büro', 'a.txt +1'], ['image', 'device', '', 'a.png'], ['image', 'rdp', 'Büro', undefined], ['text', 'device', '', 'from device'], ['text', 'rdp', 'Büro', 'from machine']]);
  assert.ok(history.list()[1].preview); assert.equal(history.list()[0].size, 7); assert.equal(history.list()[0].ref, '7');
  on.now += ECHO_MS;
  await wire.machineText('from device');
  assert.equal(history.list()[0].from.kind, 'rdp');
  await wire.machineFiles([], 8);
  assert.equal(history.list().find((e) => e.kind === 'files').gone, true);
});

test('a press on an entry carries out the plan', async () => {
  const { history, wire, log } = make();
  await wire.insert(await history.add({ kind: 'text', text: 'hi', from: {} }));
  await wire.insert(await history.add({ kind: 'image', blob: png(), name: 'p.png', from: {} }));
  await wire.machineFiles([{ name: 'a', size: 1 }], 3);
  await wire.insert(history.list()[0]);
  assert.deepEqual(log, [['clipboard', 'hi'], ['key'], ['image', 'p.png'], ['key']]);
});

test('into a terminal: typed, asked first, a picture uploaded and its path typed, none said', async () => {
  const { history, wire, log, on } = make({ kind: 'ssh', target: { kind: 'terminal', conn: 'c1' } });
  await wire.insert(await history.add({ kind: 'text', text: 'ls', from: {} }));
  await wire.insert(await history.add({ kind: 'text', text: 'a\nb', from: {} }));
  assert.deepEqual(log, [['type', 'ls'], ['ask', 'a\nb']]);
  on.run();
  await wire.insert(await history.add({ kind: 'image', blob: png(), name: 'a b.png', from: {} }));
  await wire.insert(await history.add({ kind: 'files', name: 'f', ref: '1', from: { conn: 'c1' } }));
  on.target = null;
  await wire.insert(history.list()[0]);
  assert.deepEqual(log.slice(2), [['type', 'a\nb'], ['upload', 'a b.png'], ['type', "'/home/a b.png' "], ['say', 'same_machine'], ['say', 'no_session']]);
});

test("one paste: the device's clipboard when it has text, else the newest of the history, never both", async () => {
  const { history, wire, log } = make();
  const send = (t) => log.push(['send', t]), problem = (k) => log.push(['problem', k]);
  assert.equal(await wire.paste({ read: async () => ({ problem: 'no-read' }), send, problem }), 'nothing');
  await history.add({ kind: 'text', text: 'older', from: {} });
  assert.equal(await wire.paste({ read: async () => ({ text: 'device' }), send, problem }), 'device');
  assert.deepEqual(log.splice(0), [['problem', 'no-read'], ['send', 'device']]);
  await history.add({ kind: 'text', text: 'newest', from: {} });
  assert.equal(await wire.paste({ read: async () => ({ text: '' }), send, problem }), 'history');
  assert.deepEqual(log, [['clipboard', 'newest'], ['key']]);
});
