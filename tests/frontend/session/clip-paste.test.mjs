// The plan of the one paste key (no browser): node --test tests/frontend.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plan, afterUpload } from '../../../src/Remote/Pages/Sessions/clip-paste.js';

const term = { kind: 'terminal', conn: 'c1' }, bracketed = { ...term, bracketed: true }, pic = { kind: 'picture', conn: 'c2' };
const text = (t) => ({ kind: 'text', text: t });
const png = new Blob(['x'], { type: 'image/png' });
const files = { kind: 'files', name: 'a', ref: 'r', here: true, from: { conn: 'c1' } };

test('text into a terminal never runs a line by itself', () => {
  assert.deepEqual(plan(text('ls -l\n'), term), { do: 'type', text: 'ls -l' });
  assert.deepEqual(plan(text('a\r\nb\n'), term), { do: 'ask', why: 'multiline', text: 'a\nb' });
  assert.deepEqual(plan(text('a\rb'), term), { do: 'ask', why: 'multiline', text: 'a\nb' });
  assert.deepEqual(plan(text('a\nb\n'), bracketed), { do: 'type', text: 'a\nb\n' });
  assert.deepEqual(plan(text('a\u001b[201~\u0003b'), bracketed), { do: 'type', text: 'a[201~b' });
  assert.deepEqual(plan(text('\n\n'), term), { do: 'none', why: 'empty' });
});

test('the table of the other cases', () => {
  assert.deepEqual(plan(text('hi'), pic), { do: 'clipboard+paste', text: 'hi' });
  const image = { kind: 'image', blob: png, at: new Date(2026, 0, 2, 3, 4, 5).getTime() };
  assert.deepEqual(plan(image, term), { do: 'upload', into: 'cwd', thenType: 'path', file: { blob: png, name: 'paste-20260102-030405.png' } });
  assert.deepEqual(plan(image, pic), { do: 'image+paste', blob: png, name: 'paste-20260102-030405.png' });
  assert.deepEqual(plan({ kind: 'image', preview: png }, pic), { do: 'none', why: 'no_bytes' });
  assert.deepEqual(plan(files, { ...term, conn: 'c3' }), { do: 'upload', into: 'cwd', thenType: 'path', from: 'c1', ref: 'r' });
  assert.deepEqual(plan(files, term), { do: 'none', why: 'same_machine' });
  assert.deepEqual(plan(files, pic), { do: 'files+paste', from: 'c1', ref: 'r' });
  assert.deepEqual(plan({ ...files, gone: true }, pic), { do: 'none', why: 'gone' });
  assert.deepEqual(plan({ ...files, here: false }, pic), { do: 'files+fetch', entry: files.id });
  assert.deepEqual(plan(null, pic), { do: 'none', why: 'empty' });
  assert.deepEqual(plan(text('a'), null), { do: 'none', why: 'no_session' });
});

test('after an upload the quoted paths are typed', () => {
  assert.deepEqual(afterUpload(['/home/a b', '/tmp/c']), { do: 'type', text: "'/home/a b' /tmp/c " });
  assert.deepEqual(afterUpload(['/a\nb']), { do: 'none', why: 'path' });
  assert.deepEqual(afterUpload(null), { do: 'none', why: 'path' });
});
