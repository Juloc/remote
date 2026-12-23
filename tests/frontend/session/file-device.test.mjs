import test from 'node:test';
import assert from 'node:assert/strict';
import { entriesAt, kindOf } from '../../../src/Remote/Pages/Sessions/file-device.js';

test('a chosen folder reads like a folder: folders first with their size, and each entry is sent with its paths', () => {
  const f = (path, size) => ({ path, file: { size } }), all = [f('Urlaub/b.png', 5), f('Urlaub/Tag 1/a.jpg', 7), f('Urlaub/Tag 1/c/d.txt', 1), f('Urlaub/a.txt', 2)];
  assert.deepEqual(entriesAt(all, []).map((e) => [e.name, e.dir, e.size]), [['Urlaub', true, 15]]);
  const here = entriesAt(all, ['Urlaub']);
  assert.deepEqual(here.map((e) => [e.name, e.dir, e.size]), [['Tag 1', true, 8], ['a.txt', false, 2], ['b.png', false, 5]]);
  assert.deepEqual(here[0].items.map((i) => i.path), ['Tag 1/a.jpg', 'Tag 1/c/d.txt']); assert.deepEqual(here[1].items.map((i) => i.path), ['a.txt']);
  assert.deepEqual(entriesAt(all, ['Urla']), []);
  assert.deepEqual([kindOf({ name: 'x.PNG' }), kindOf({ name: 'x', dir: true }), kindOf({ name: 'x.sh' })], ['im', 'dir', 'file']);
});
