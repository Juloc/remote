// What the machine copied (files, a picture), the download and its progress, the waiting offer (no browser): node --test tests/frontend
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { topLevel, downloadName, pendingStep, createIncoming, PENDING_MAX_MS } from '../../../src/Remote/Pages/Sessions/clip-incoming.js';

const tt = (key, p) => (p ? `${key}${JSON.stringify(p)}` : key);

function make(extra = {}) {
  const log = { say: [], progress: [], started: [], requested: [], cancelled: [], refresh: 0, written: [], saved: [] };
  let clock = 1000;
  const client = { requestDownload: (b, p) => log.requested.push([b, p]), cancelDownload: (b) => log.cancelled.push(b) };
  const o = {
    t: tt, now: () => clock, getClient: () => client, say: (text) => log.say.push(text), progress: (text, cancel) => log.progress.push([text, cancel]), refresh: () => { log.refresh++; },
    convert: async (bytes, format) => ({ png: true, format, size: bytes.length }), startDownload: (ticket, name) => log.started.push([ticket, name]), saveBlob: (blob, name) => log.saved.push(name),
    writeImage: async (blob) => { log.written.push(blob); }, writeText: async (text) => { log.written.push(text); return { ok: true }; }, objectUrl: () => 'blob:x', revoke: () => {}, focused: () => true,
    ...extra,
  };
  return { inc: createIncoming(o), log, tick: (ms) => { clock += ms; } };
}

test('topLevel: files and folders become rows of the top level with count and size; an unknown size makes the sum unknown', () => {
  const rows = topLevel([{ name: 'a.txt', size: 5, dir: false }, { name: 'pics', size: 0, dir: true }, { name: 'pics/x.png', size: 100, dir: false }, { name: 'pics/sub/y.png', size: 20, dir: false }, { name: 'docs/z.md', size: -1, dir: false }]);
  assert.deepEqual(rows.map((r) => [r.name, r.dir, r.count, r.size]), [['a.txt', false, 1, 5], ['pics', true, 2, 120], ['docs', true, 1, -1]]);
  assert.equal(downloadName(rows[0]), 'a.txt');
  assert.equal(downloadName(rows[1]), 'pics.zip');
  assert.deepEqual(topLevel([]), []);
});

test('pendingStep: a gesture writes what waits while it is fresh, anything else drops it', () => {
  const p = { kind: 'text', data: 'x', at: 1000 };
  assert.deepEqual(pendingStep(p, 'gesture', 1000 + 5), { pending: p, write: p });
  assert.deepEqual(pendingStep(p, 'gesture', 1000 + PENDING_MAX_MS), { pending: null, write: null });
  for (const e of ['copy', 'newer', 'end', 'away']) assert.deepEqual(pendingStep(p, e, 1001), { pending: null, write: null });
  assert.deepEqual(pendingStep(null, 'gesture', 1), { pending: null, write: null });
});

test('files from the machine are listed and said once; an empty list clears them', () => {
  const { inc, log } = make();
  inc.onFiles(4, [{ name: 'a.txt', size: 3, dir: false }]);
  assert.equal(inc.files.batch, 4);
  assert.match(log.say[0], /clip_files_offered.*clip_one_file/);
  inc.onFiles(5, [{ name: 'a', size: 0, dir: true }, { name: 'a/b', size: 1, dir: false }, { name: 'c', size: 1, dir: false }]);
  assert.match(log.say[1], /clip_many_files.*n.*2/);
  inc.onFiles(6, []);
  assert.equal(inc.files, null);
});

test('a download asks the server for the path, follows its progress, collects by the ticket and ends with a note; a second one is refused meanwhile', () => {
  const { inc, log } = make();
  inc.onFiles(7, [{ name: 'pics/x.png', size: 100, dir: false }]);
  assert.equal(inc.download('pics', 'pics.zip', 'pics.zip'), true);
  assert.deepEqual(log.requested, [[7, 'pics']]);
  assert.equal(inc.running, true);
  assert.equal(inc.download('', 'all', 'all'), false);
  assert.match(log.say.at(-1), /dl_busy/);
  inc.onState({ batch: 99, state: 'ready', text: 'wrong' });                    // another batch: ignored
  assert.deepEqual(log.started, []);
  inc.onState({ batch: 7, state: 'ready', done: 0, total: 100, text: 'TICKET' });
  assert.deepEqual(log.started, [['TICKET', 'pics.zip']]);
  inc.onState({ batch: 7, state: 'running', done: 50, total: 100, text: '' });
  assert.match(log.progress.at(-1)[0], /dl_progress/);
  assert.equal(typeof log.progress.at(-1)[1].run, 'function');
  inc.onState({ batch: 7, state: 'done', done: 100, total: 100, text: '' });
  assert.equal(log.progress.at(-1)[0], null);
  assert.equal(inc.running, false);
  assert.match(log.say.at(-1), /dl_done/);
});

test('a failed download shows the reason of the server, and cancel tells the server and clears the line', () => {
  const { inc, log } = make();
  inc.onFiles(1, [{ name: 'a', size: 1, dir: false }]);
  inc.download('a', 'a', 'a');
  inc.onState({ batch: 1, state: 'failed', done: 0, total: 0, text: 'The machine refused.' });
  assert.equal(log.say.at(-1), 'The machine refused.');
  assert.equal(inc.running, false);
  inc.download('a', 'a', 'a');
  log.progress.at(-1)[1].run();
  assert.deepEqual(log.cancelled, [1]);
  assert.equal(log.progress.at(-1)[0], null);
  assert.equal(inc.running, false);
});

test('there is nothing to download without an offer or a client', () => {
  const a = make();
  assert.equal(a.inc.download('x', 'x', 'x'), false);
  const b = make({ getClient: () => null });
  b.inc.onFiles(1, [{ name: 'a', size: 1, dir: false }]);
  assert.equal(b.inc.download('a', 'a', 'a'), false);
});

test('a picture from the machine is converted, shown and copied to the device when the page has the focus', async () => {
  const { inc, log } = make();
  await inc.onImage(2, new Uint8Array(10));
  assert.deepEqual(inc.image, { png: true, format: 2, size: 10 });
  assert.equal(inc.imageUrl, 'blob:x');
  assert.equal(log.written.length, 1);
  assert.equal(inc.pending, null);
  inc.saveImage('20261213-120000');
  assert.deepEqual(log.saved, ['rs.js.clip_image_file-20261213-120000.png']);
});

test('a picture the device refuses waits for a gesture and is then written once; the newest copy wins', async () => {
  let allow = false;
  const { inc, log, tick } = make({ writeImage: async (b) => { if (!allow) throw new Error('no focus'); log.written.push(b); } });
  await inc.onImage(1, new Uint8Array(3));
  assert.equal(inc.pending.kind, 'image');
  assert.match(log.say.at(-1), /clip_image_waiting/);
  assert.equal(await inc.retry(), false);                  // still refused: it keeps waiting
  assert.equal(inc.pending.kind, 'image');
  allow = true; tick(1000);
  assert.equal(await inc.retry(), true);
  assert.equal(inc.pending, null);
  assert.equal(log.written.length, 1);
  assert.equal(await inc.retry(), false);                  // nothing left to write
});

test('a newer copy replaces the waiting one; the person copying elsewhere or leaving drops it', async () => {
  const { inc } = make({ writeImage: async () => { throw new Error('no'); } });
  await inc.onImage(1, new Uint8Array(3));
  assert.ok(inc.pending);
  inc.textArrived();
  assert.equal(inc.pending, null);
  inc.waitText('hello');
  assert.equal(inc.pending.kind, 'text');
  inc.copied();
  assert.equal(inc.pending, null);
  inc.waitText('again'); inc.away();
  assert.equal(inc.pending, null);
});

test('a waiting text is written on the next gesture and goes away after the limit of time', async () => {
  const { inc, log, tick } = make();
  inc.waitText('hello');
  assert.equal(await inc.retry(), true);
  assert.deepEqual(log.written, ['hello']);
  inc.waitText('late'); tick(PENDING_MAX_MS + 1);
  assert.equal(await inc.retry(), false);
  assert.equal(inc.pending, null);
});

test('a picture that arrives while an older one is still converting does not replace the newer one', async () => {
  let release;
  const slow = new Promise((r) => { release = r; });
  const { inc } = make({ convert: async (bytes) => { if (bytes.length === 1) await slow; return { size: bytes.length }; } });
  const first = inc.onImage(2, new Uint8Array(1));
  await inc.onImage(2, new Uint8Array(2));
  release();
  assert.equal(await first, false);
  assert.equal(inc.image.size, 2);
});

test('a reconnect: the same session keeps its files and says so; a new session loses them and says that in one line; what waits is offered again', async () => {
  const a = make();
  a.inc.onFiles(3, [{ name: 'a', size: 1, dir: false }]);
  a.log.say.length = 0;
  assert.equal(a.inc.reconnected(true), 'still');
  assert.equal(a.inc.files.batch, 3);
  assert.equal(a.log.say.length, 1);
  assert.equal(a.inc.reconnected(false), 'lost');
  assert.equal(a.inc.files, null);
  assert.match(a.log.say.at(-1), /clip_offer_lost/);
  assert.equal(a.log.say.length, 2);
  const b = make();
  b.inc.waitText('x');
  assert.equal(b.inc.reconnected(false), 'again');
  assert.match(b.log.say.at(-1), /clip_offer_again/);
  assert.equal(await b.inc.retry(), true);
  const c = make();
  assert.equal(c.inc.reconnected(true), 'none');
  assert.equal(c.log.say.length, 0);
});

test('a download that ran when the line broke is over after the reconnect', () => {
  const { inc, log } = make();
  inc.onFiles(1, [{ name: 'a', size: 1, dir: false }]);
  inc.download('a', 'a', 'a');
  inc.reconnected(true);
  assert.equal(inc.running, false);
  assert.equal(log.progress.at(-1)[0], null);
});

test('a waiting offer is dropped by a timer after the limit, and dispose lets go of the picture and the wait', () => {
  const timers = [];
  const { inc } = make({ later: (fn, ms) => { timers.push([fn, ms]); return timers.length; }, unlater: () => {} });
  inc.waitText('x');
  assert.ok(inc.pending);
  const last = timers[timers.length - 1];
  assert.equal(last[1], PENDING_MAX_MS);
  last[0]();
  assert.equal(inc.pending, null);
  inc.waitText('y');
  inc.dispose();
  assert.equal(inc.pending, null);
});

test('what waited is never written over something newer that was copied elsewhere meanwhile', async () => {
  let moved = 'new';
  const { inc, log } = make({ moved: async () => moved, focused: () => false });
  inc.waitText('from the machine');
  assert.equal(await inc.retry(), false); assert.deepEqual(log.written, []); assert.equal(inc.pending, null);
  moved = 'unknown';                                         // the page may not look, and the person was elsewhere: rather nothing
  inc.waitText('from the machine'); assert.equal(await inc.retry(), false); assert.deepEqual(log.written, []);
  moved = 'same';
  inc.waitText('from the machine'); inc.away(); assert.equal(await inc.retry(), true); assert.deepEqual(log.written, ['from the machine']);
});

test('our own picture on its way back is neither offered nor written', async () => {
  const { inc, log } = make({ fresh: async () => false });
  assert.equal(await inc.onImage(1, new Uint8Array(3)), false);
  assert.equal(inc.image, null); assert.deepEqual(log.written, []);
});
