// The player of the sound and the recorder of the microphone (stream-audio-worklet.js) without a browser. The player gets blocks as xrdp sends them (2048 samples at 44100 Hz, 46 ms), with a line that is a little uneven.
import test from 'node:test';
import assert from 'node:assert/strict';

const made = {};
globalThis.sampleRate = 48000; globalThis.currentFrame = 0;
globalThis.AudioWorkletProcessor = class { constructor() { this.port = { postMessage: (m) => { this.last = m; } }; } };
globalThis.registerProcessor = (name, cls) => { made[name] = cls; };
await import('../../../src/Remote/Pages/Sessions/stream-audio-worklet.js');

/** Plays a 1000 Hz tone for so many seconds; late(n) is how many ms the n-th block comes after its time. Returns the output and the player. */
function play(seconds, late, tone = 1000) {
  const p = new made['jul-player'](), out = new Float32Array(seconds * 48000), SIZE = 2048, blocks = [];
  for (let n = 0; n * SIZE < seconds * 44100; n++) blocks.push({ at: (n + 1) * SIZE / 44.1 + late(n), n });
  blocks.reduce((t, b) => (b.at = Math.max(b.at, t)), 0);          // a socket keeps the order
  let i = 0;
  for (let f = 0; f + 128 <= out.length; f += 128) {
    globalThis.currentFrame = f;
    while (i < blocks.length && blocks[i].at <= f / 48) {
      const pcm = new Int16Array(SIZE * 2);
      for (let k = 0; k < SIZE; k++) pcm[2 * k] = pcm[2 * k + 1] = 9000 * Math.sin(2 * Math.PI * tone * (blocks[i].n * SIZE + k) / 44100);
      p.onmessage({ type: 'pcm', buffer: pcm.buffer, offset: 0, length: pcm.length, channels: 2, rate: 44100 }); i++;
    }
    const l = out.subarray(f, f + 128); p.process([], [[l, new Float32Array(128)]]);
  }
  return { p, out };
}
const wobble = (n) => ((n * 7919) % 35);          // 0 to 34 ms

test('a steady machine: after the start no gap in three minutes, and the delay stays small', () => {
  const { p } = play(180, wobble);
  assert.ok(p.underruns <= 1, 'gaps: ' + p.underruns);
  assert.ok(p.targetMs <= 90, 'reserve: ' + p.targetMs);
});

test('the pitch does not jump with every block', () => {
  const { out } = play(30, wobble);
  // the length of every ten periods between 20 and 30 s
  const cross = []; for (let i = 20 * 48000; i < out.length - 1; i++) if (out[i] < 0 && out[i + 1] >= 0) cross.push(i + out[i] / (out[i] - out[i + 1]));
  const ten = []; for (let i = 10; i < cross.length; i += 10) ten.push(cross[i] - cross[i - 10]);
  const min = Math.min(...ten), max = Math.max(...ten);
  assert.ok((max - min) / 480 < 0.003, `between ${min} and ${max} samples`);
});

test('a line that stood still for a moment: one gap, then a reserve that is large enough', () => {
  const { p } = play(60, (n) => wobble(n) + (n === 200 ? 120 : 0));
  assert.ok(p.underruns <= 2, 'gaps: ' + p.underruns);
});

/** What the recorder makes of a tone: the level of the 16 kHz samples (1 is as loud as it went in) and how many came. */
function record(tone, rate = 16000, seconds = 1) {
  const c = new made['jul-capture']({ processorOptions: { rate } }), got = [];
  c.port.postMessage = (m) => got.push(...new Int16Array(m.buffer));
  for (let f = 0; f < seconds * 48000; f += 128) c.process([[Float32Array.from({ length: 128 }, (_, k) => 0.5 * Math.sin(2 * Math.PI * tone * (f + k) / 48000))]]);
  const tail = got.slice(got.length >> 1); return { level: Math.sqrt(2 * tail.reduce((s, v) => s + v * v, 0) / tail.length) / 16384, n: got.length };
}

test('the microphone: speech comes through as it is, what 16 kHz cannot hold is gone instead of folded back', () => {
  for (const tone of [200, 1000, 3000, 6000]) assert.ok(Math.abs(record(tone).level - 1) < 0.03, tone + ' Hz: ' + record(tone).level);
  for (const tone of [9500, 11000, 15000]) assert.ok(record(tone).level < 0.01, tone + ' Hz: ' + record(tone).level);
  assert.equal(record(1000).n, 16000);
  assert.ok(Math.abs(record(1000, 44100).level - 1) < 0.03 && Math.abs(record(1000, 48000).level - 1) < 0.03);
});
