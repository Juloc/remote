// The sound, microphone and clipboard checks: which lines say what, by the text key (the fake page answers every text with its own attribute name).
import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.document = { getElementById: () => ({ getAttribute: (a) => a, hasAttribute: () => true }), documentElement: { lang: 'en' } };
const { audioLines } = await import('../../../src/Remote/Pages/Sessions/audiodiag.js');
const { ClipDiag, NOTE, CHANNEL_WAIT_MS } = await import('../../../src/Remote/Pages/Sessions/clipdiag.js');

const key = (l) => l.text.replace('data-t-rs-o-audio-', 'a:').replace('data-t-rs-js-cd-', 'c:');
const audio = (o = {}) => ({ supported: true, wanted: true, state: 'running', active: true, micSupported: true, micOn: false, micLevel: 0, micChunks: 0, createdAt: 0,
  remote: { output: true, microphone: true, recording: false }, stats: { received: 10, blocks: 5, ignored: 0, peak: 0.5, bufferedMs: 40, targetMs: 60, underruns: 0, dropped: 0 }, ...o });

test('sound: a VNC session has no sound; no engine says so', () => {
  assert.deepEqual(audioLines({ audio: null, vnc: true }).map(key), ['a:vnc']);
  assert.deepEqual(audioLines({ audio: null }).map(key), ['a:none']);
});
test('sound: channel, playing and received blocks are ok; muted by the person is only a note', () => {
  const l = audioLines({ audio: audio(), micPerm: 'granted' });
  assert.deepEqual(l.slice(0, 3).map((x) => [key(x), x.ok]), [['a:channelyes', true], ['a:playon', true], ['a:received', true]]);
  const off = audioLines({ audio: audio({ wanted: false }), micPerm: 'unknown' });
  assert.deepEqual([key(off[1]), off[1].ok], ['a:playoff', null]);
});
test('sound: a desktop without the channel, and one that stays silent after the wait', () => {
  assert.equal(audioLines({ audio: audio({ remote: { output: false, microphone: false, recording: false } }) })[0].ok, false);
  const silent = audioLines({ audio: audio({ stats: { received: 0, blocks: 0, ignored: 0, peak: 0, bufferedMs: 0, targetMs: 0, underruns: 0, dropped: 0 } }), now: 60000 });
  assert.ok(silent.some((x) => key(x) === 'a:silent'));
});
test('microphone: insecure page, off, recording, and a refusal with a hint', () => {
  assert.ok(audioLines({ audio: audio(), secure: false }).some((x) => key(x) === 'a:micinsecure' && x.ok === false));
  assert.ok(audioLines({ audio: audio() }).some((x) => key(x) === 'a:micoff'));
  assert.ok(audioLines({ audio: audio({ micOn: true, remote: { output: true, microphone: true, recording: true } }) }).some((x) => key(x) === 'a:micrecording' && x.ok === true));
  const denied = audioLines({ audio: audio(), micPerm: 'denied', kind: 'firefox' });
  assert.equal(denied[denied.length - 1].ok, false);
});

const clk = () => { let n = 1000; const f = () => n; f.add = (ms) => { n += ms; }; return f; };
const find = (lines, id) => lines.find((l) => l.id === id);
test('clipboard: waiting, then ready (with files), or missing after the wait or on a report of no', () => {
  const now = clk(), d = new ClipDiag(now);
  assert.equal(find(d.lines(), 'channel').ok, null);
  d.serverNote({ ready: true, files: true, note: NOTE.status });
  assert.deepEqual([find(d.lines(), 'channel').ok, find(d.lines(), 'channel').text], [true, 'data-t-rs-js-cd-channel-files']);
  const e = new ClipDiag(now); now.add(CHANNEL_WAIT_MS + 1);
  assert.equal(find(e.lines(), 'channel').ok, false);
});
test('clipboard: what went in each direction, the browser answer and the last problem', () => {
  const now = clk(), d = new ClipDiag(now);
  assert.equal(find(d.lines(), 'from').ok, null); assert.equal(find(d.lines(), 'error').ok, true);
  d.vmText(12, { ok: true, how: 'api' });
  assert.equal(find(d.lines(), 'from').ok, true);
  d.vmText(5, { ok: false, reason: 'denied' });
  assert.equal(find(d.lines(), 'from').ok, false); assert.equal(find(d.lines(), 'error').ok, false);
  d.sentText(3, 'sent'); assert.equal(find(d.lines(), 'to').ok, null);
  d.serverNote({ ready: true, files: false, note: NOTE.textFetchedByVm }); assert.equal(find(d.lines(), 'to').ok, true);
  d.sentText(3, 'offline'); assert.equal(find(d.lines(), 'to').ok, false);
});
test('clipboard: an insecure page or a refused permission is a failing browser line, with a hint', () => {
  const d = new ClipDiag(clk());
  assert.equal(find(d.lines({ perm: { secure: false, hasApi: false, canRead: false, canWrite: false, read: 'unsupported', write: 'unsupported' }, kind: 'chromium' }), 'browser').ok, false);
  const l = d.lines({ perm: { secure: true, hasApi: true, canRead: true, canWrite: true, read: 'denied', write: 'granted' }, kind: 'chromium' });
  assert.equal(find(l, 'browser').ok, false); assert.equal(find(l, 'hint').ok, false);
});
test('clipboard: a new connection asks the channel to report again', () => {
  const d = new ClipDiag(clk()); d.serverNote({ ready: true, files: false, note: 0 }); d.connected();
  assert.equal(find(d.lines(), 'channel').ok, null);
});
