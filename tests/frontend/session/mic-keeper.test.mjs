// When the microphone goes off by itself and when it comes back (mic-keeper.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { MicKeeper, HIDDEN_MS, BACK_MS } from '../../../src/Remote/Pages/Sessions/mic-keeper.js';

function make() {
  const w = { now: 1000, timers: new Map(), n: 0, off: [] };
  w.keeper = new MicKeeper({ off: (why) => w.off.push(why), now: () => w.now, later: (f, ms) => { w.timers.set(++w.n, { f, ms }); return w.n; }, cancel: (id) => w.timers.delete(id) });
  return w;
}

test('out of sight for long switches it off, a short look elsewhere does not', () => {
  const w = make();
  w.keeper.seen(false);
  assert.deepEqual([...w.timers.values()].map((x) => x.ms), [HIDDEN_MS]);
  w.keeper.seen(true);
  assert.equal(w.timers.size, 0);
  w.keeper.seen(false); [...w.timers.values()][0].f();
  assert.deepEqual(w.off, ['hidden']);
});

test('a line that broke for a moment brings it back once, into the same session only', () => {
  const w = make();
  w.keeper.lost(true); w.now += 700; w.keeper.lost(false);          // the first try did not get through
  assert.equal(w.keeper.back(true), 'on');
  assert.equal(w.keeper.back(true), '');
  w.keeper.lost(true);
  assert.equal(w.keeper.back(false), 'off');
  w.keeper.lost(true); w.now += BACK_MS;
  assert.equal(w.keeper.back(true), 'off');
});

test('it never comes on by itself when it was off or the person switched it off', () => {
  const w = make();
  w.keeper.lost(false);
  assert.equal(w.keeper.back(true), '');
  w.keeper.lost(true); w.keeper.forget();
  assert.equal(w.keeper.back(true), '');
});
