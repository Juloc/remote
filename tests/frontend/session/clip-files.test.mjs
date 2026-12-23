import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFilePeer, fileMessage, newerElsewhere } from '../../../src/Remote/Pages/Sessions/clip-files.js';
import { createIncoming } from '../../../src/Remote/Pages/Sessions/clip-incoming.js';
import { ClipOrder, sameClip, textSig, itemSig } from '../../../src/Remote/Pages/Sessions/clip-order.js';

const person = '01a2a3e1-3c5f-7f1a-bb9d-172a12ca0ed3', E = 'entry-0001';
function channels() {
  const all = new Set();
  return class { constructor(name) { this.name = name; all.add(this); } postMessage(data) { for (const c of all) if (c !== this && c.name === this.name) queueMicrotask(() => c.onmessage?.({ data: structuredClone(data) })); } close() { all.delete(this); } };
}

test('files and a folder travel from the page of one computer to the page of the other, one ticket after the other', async () => {
  const Channel = channels(), files = [{ name: 'f', size: 0, dir: true }, { name: 'f/a.txt', size: 3, dir: false }, { name: 'b.txt', size: 0, dir: false }, { name: 'c.txt', size: 1, dir: false }, { name: 'empty', size: 0, dir: true }], asked = [];
  createFilePeer({ person, Channel, held: (x) => (x === E ? files : null), ticket: async (p) => { asked.push(p); return 'T-' + p; } });
  createFilePeer({ person, Channel, held: () => null, ticket: async () => { throw new Error('not mine'); } });
  const b = createFilePeer({ person, Channel, held: () => null, ticket: async () => null, load: async (x) => new Blob([x]) });
  const list = await b.list(E); assert.equal(list.length, 5);
  const items = await b.fetch(E, list);
  assert.deepEqual(items.map((i) => i.path + (i.dir ? '/' : '')), ['f/a.txt', 'b.txt', 'c.txt', 'empty/']);
  assert.equal(items[0].file.name, 'a.txt'); assert.equal(await items[0].file.text(), 'T-f/a.txt'); assert.deepEqual(asked, ['f/a.txt', 'c.txt']);
  await assert.rejects(b.fetch(E, [{ name: 'not/offered', size: 1, dir: false }]));
});

test('nobody has them any more: the asking page stops waiting; another person hears nothing', async (t) => {
  const Channel = channels(); t.mock.timers.enable({ apis: ['setTimeout'] });
  createFilePeer({ person: person.replace('0', '1'), Channel, held: () => [{ name: 'a', size: 1, dir: false }], ticket: async () => 'T' });
  const b = createFilePeer({ person, Channel, held: () => null, ticket: async () => null });
  const asked = b.list(E); t.mock.timers.tick(2001); assert.equal(await asked, null);
});

test('a message that is not exactly the shape is dropped', () => {
  const key = 'key-00001';
  for (const m of [null, {}, { t: 'list', key }, { t: 'file', key, entry: E, path: 5 }, { t: 'files', key, files: [{ name: '', size: 1, dir: false }] }, { t: 'ticket', key, ticket: 'x'.repeat(65) }, { t: 'offer', key, entry: E, device: { p: 1, rgb: [1] } }]) assert.equal(fileMessage(m), null);
  assert.ok(fileMessage({ t: 'offer', key, entry: E, device: textSig('x') }));
});

const files = { id: E, kind: 'files', name: 'a.pdf', at: 1000, from: { conn: 'A' } }, text = (s, at, conn = '') => ({ id: 't' + at, kind: 'text', text: s, at, from: { conn } });
const look = (list, sig, o = {}) => { const r = newerElsewhere({ list, conn: 'B', sig, known: { sig: null, at: 0 }, at: () => null, same: sameClip, textSig, ...o }); return r.entry ? (r.sure ? 'files' : 'ask') : 'device'; };
test('the newest copy wins between two computers', () => {
  assert.equal(look([files], null), 'files');                                                   // nothing here
  assert.equal(look([files, text('old', 500)], textSig('old')), 'files');                        // the older text of the finding
  assert.equal(look([files], textSig('old'), { at: () => textSig('old') }), 'files');            // it was here when the files were copied
  assert.equal(look([files], textSig('old'), { known: { sig: textSig('old'), at: 900 } }), 'files');
  assert.equal(look([files], textSig('new'), { known: { sig: textSig('new'), at: 1100 } }), 'device');
  assert.equal(look([files], textSig('never seen')), 'ask');
  assert.equal(look([text('newer', 1500), files], textSig('newer')), 'device');
  assert.equal(look([{ ...files, from: { conn: 'B' } }], textSig('old')), 'device');             // its own files: clip-order.js
  assert.equal(look([{ ...files, gone: true }], textSig('old')), 'device');
  const o = new ClipOrder(() => 1200), mine = itemSig([{ path: 'x', file: { size: 1 } }]); o.look(mine);
  assert.equal(look([files], mine, { known: { sig: o.device, at: o.seenAt } }), 'device');       // files copied here afterwards, pasted twice
});

test('one press saves what the machine copied; a ticket for another page waits its turn and says nothing', async () => {
  const said = [], offers = [], asked = [], client = { requestDownload: (b, p) => asked.push(p) };
  const inc = createIncoming({ t: (k) => k, getClient: () => client, say: (x) => said.push(x), progress: (x) => x && said.push(x), refresh() {}, startDownload: (x, n) => said.push('save ' + x + ' ' + n), offer: (line, act) => offers.push(act) });
  inc.onFiles(4, [{ name: 'a.pdf', size: 3, dir: false }]);
  assert.equal(offers.length, 1); assert.deepEqual(said, []);
  const one = inc.ticketFor('a.pdf'), two = inc.ticketFor('a.pdf'); await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(asked, ['a.pdf']); inc.onState({ batch: 4, state: 'ready', text: 'T1' }); assert.equal(await one, 'T1'); assert.equal(inc.running, false);
  inc.onState({ batch: 4, state: 'done', done: 3 }); await new Promise((r) => setTimeout(r, 0)); assert.equal(asked.length, 2);
  inc.onState({ batch: 4, state: 'failed', text: 'no' }); assert.equal(await two, null); assert.deepEqual(said, []);
  offers[0].run(); inc.onState({ batch: 4, state: 'ready', text: 'T2' }); assert.ok(said.includes('save T2 a.pdf'));
});
