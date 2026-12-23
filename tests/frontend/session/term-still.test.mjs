import test from 'node:test';
import assert from 'node:assert/strict';
import { lastRows, colourOfIndex, ROWS } from '../../../src/Remote/Pages/Sessions/term-still.js';

test('the last lines that hold something, not the empty rest of the screen', () => {
  const buf = (lines, cursor) => ({ length: lines.length, text: (i) => lines[i], cursor });
  assert.deepEqual(lastRows(buf(['a', 'b', '$ ', '', '', ''], 2)), { from: 0, to: 2 });
  assert.deepEqual(lastRows(buf(Array.from({ length: 100 }, (_, i) => 'x' + i), 99)), { from: 100 - ROWS, to: 99 });
  assert.deepEqual(lastRows(buf(['', '', ''], 0)), { from: 0, to: 0 });
  assert.deepEqual(lastRows(buf(['top', '', 'foot'], 0)), { from: 0, to: 2 }, 'a full-screen program: its last line counts, wherever the cursor is');
});
test('the numbers of the colours', () => {
  const theme = { foreground: '#fff', red: '#f00' };
  assert.equal(colourOfIndex(1, theme), '#f00'); assert.equal(colourOfIndex(2, theme), '#fff');
  assert.equal(colourOfIndex(16, theme), 'rgb(0 0 0)'); assert.equal(colourOfIndex(231, theme), 'rgb(255 255 255)'); assert.equal(colourOfIndex(196, theme), 'rgb(255 0 0)'); assert.equal(colourOfIndex(244, theme), 'rgb(128 128 128)');
});
