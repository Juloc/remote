import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ClipOrder, EarlyWrite, copies, textSig, fileSig, itemSig, pictureSig, sameClip } from '../../../src/Remote/Pages/Sessions/clip-order.js';

const rgb = (v, off = 0) => Uint8Array.from({ length: 768 }, (_, i) => (v + i) % 200 + off);
const kinds = { text: [textSig('one'), textSig('two')], picture: [pictureSig(400, 300, rgb(1)), pictureSig(400, 300, rgb(90))], file: [fileSig([{ name: 'a.pdf', size: 5 }]), fileSig([{ name: 'b.pdf', size: 5 }])], folder: [fileSig([{ name: 'f/a', size: 1 }, { name: 'f/b', size: 2 }]), fileSig([{ name: 'g/a', size: 1 }])] };
const clock = () => { const c = { t: 100000 }; return [c, new ClipOrder(() => c.t)]; };

for (const [kind, [a, b]] of Object.entries(kinds)) {
  test(`${kind}: the newest copy wins, both ways and crosswise`, () => {
    const [c, o] = clock();
    assert.equal(o.paste(a), 'send'); o.sent(a);                          // copied here, pasted there
    assert.equal(o.paste(a), 'key');                                     // pasted again
    c.t += 5000; o.hand();
    assert.equal(o.machineCopied(b), 'new');                             // copied there afterwards
    assert.equal(o.paste(a), 'key');                                     // what still lies here is older: the machine's own is pasted
    o.delivered(b); assert.equal(o.paste(b), 'key');
    c.t += 5000; assert.equal(o.look(a), 'new');                          // copied here again: seen when the page gets the focus ...
    assert.equal(o.paste(a), 'send');                                    // ... and still the newest when it is pasted
  });
  test(`${kind}: what we put there never comes back as new`, () => {
    const [c, o] = clock();
    o.paste(a); o.sent(a); o.hand(); c.t += 800;                         // Ctrl+V, and the clipboard manager there takes it over
    assert.equal(o.machineCopied(a), 'known');
    c.t += 600000; assert.equal(o.machineCopied(a), 'known');            // told again long after, by nobody's hand
    o.hand(); c.t += 200; assert.equal(o.machineCopied(a), 'new');        // the person really copied it there again
  });
  test(`${kind}: what lay there before the connection does not come out, a kept session goes on`, () => {
    const [c, o] = clock();
    o.connected(false); c.t += 500;
    assert.equal(o.machineCopied(b), 'known'); assert.equal(o.paste(a), 'send'); o.sent(a);
    o.connected(true); assert.equal(o.paste(a), 'key');
    c.t += 5000; o.connected(false); assert.equal(o.paste(a), 'send');     // another session knows nothing
    c.t += 200; o.hand(); assert.equal(o.machineCopied(b), 'new');        // copied right after the start, by hand
  });
  test(`${kind}: one that did not arrive goes again`, () => { const [, o] = clock(); o.paste(a); o.sent(a); o.failed(); assert.equal(o.paste(a), 'send'); });
}

test('nothing here: the key alone; picked from the history: that is the newest there; the same copied again in this page counts', () => {
  const [, o] = clock(), [a, b] = kinds.text;
  o.machineCopied(a); assert.equal(o.paste(null), 'key');
  assert.equal(o.paste(b), 'send'); o.sent(b); o.sent(a); assert.equal(o.paste(b), 'key');
  o.copiedHere(); assert.equal(o.paste(b), 'send');
});
test('a folder is the same whether its folders are named or follow from the paths', () => {
  assert.deepEqual(fileSig([{ name: 'f', dir: true, size: 0 }, { name: 'f/a', size: 3 }]), itemSig([{ path: 'f/a', file: { size: 3 } }]));
  assert.ok(!sameClip(itemSig([{ path: 'e', dir: true }]), itemSig([{ path: 'g', dir: true }])));
});
test('the keys that copy', () => {
  const key = (key, o = {}) => copies({ key, ctrlKey: true, altKey: false, shiftKey: false, ...o });
  assert.ok(key('c') && key('X') && key('Insert') && key('C', { shiftKey: true }) && copies({ key: 'c', metaKey: true }));
  assert.ok(!key('v') && !key('c', { altKey: true }) && !key('Insert', { shiftKey: true }) && !key('c', { ctrlKey: false }) && !key('c', { repeat: true }));
});

test('a picture stays itself when it is encoded again or made smaller, another one does not', () => {
  assert.ok(sameClip(pictureSig(3200, 2400, rgb(1)), pictureSig(1600, 1200, rgb(1, 3))));
  assert.ok(!sameClip(pictureSig(3200, 2400, rgb(1)), pictureSig(3200, 1200, rgb(1))));
  assert.ok(!sameClip(pictureSig(10, 10, rgb(1)), textSig('x')) && !sameClip(null, null));
  assert.ok(sameClip(textSig('a\r\nb'), textSig('a\nb')));
});

const early = (focus = true) => {
  const w = { put: [], focus };
  const nav = { clipboard: { write: async ([item]) => { const blob = await item.data['text/plain']; w.put.push(await blob.text()); } } };
  w.timers = []; w.e = new EarlyWrite({ nav, Item: class { constructor(d) { this.data = d; } }, focused: () => w.focus, later: (f) => w.timers.push(f), unlater() {} });
  return w;
};
test('a copy begun with the key arrives although the window was left at once', async () => {
  const w = early(); assert.equal(w.e.begin(), true); w.focus = false;
  assert.equal(await w.e.finish('from the machine'), true); assert.deepEqual(w.put, ['from the machine']);
  assert.equal(await w.e.finish('later'), false);          // none begun: the ordinary way
});
test('when nothing was copied the clipboard stays as it is, and without the focus nothing is begun', async () => {
  const w = early(); w.e.begin(); w.timers[0](); assert.equal(await w.e.finish('x'), false); assert.deepEqual(w.put, []);
  const l = early(); l.e.begin(); l.e.left(); assert.equal(l.timers.length, 2); l.timers[1](); assert.equal(await l.e.finish('x'), false);          // left: only a moment more
  const v = early(false); assert.equal(v.e.begin(), false);
  const u = early(); u.e.begin(); u.e.begin(); await u.e.finish('second'); assert.deepEqual(u.put, ['second']);
});
