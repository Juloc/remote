// How the bar of a computer fits: which step comes when, and what comes back when room is left (docs/DECISIONS.md 58).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fitRow } from '../../../src/Remote/Pages/Sessions/pc-bar.js';

// a row of made-up widths: what each step saves
const SAVES = { 'no-names': 110, under: 180, 'no-disk': 140, 'no-ram': 130, signs: 330, tight: 40, 'no-meter': 60, 'no-title': 100 };
const row = (room, need = 1460) => { const on = new Set(); const over = () => need - [...on].reduce((n, s) => n + (s === 'under' && on.has('no-disk') ? 60 : SAVES[s]), 0) > room; return { on, over, taken: fitRow(over, (s) => on.add(s), (s) => on.delete(s)) }; };

test('wide: nothing goes; a little narrower: the names, then the bars go under their sizes', () => {
  assert.deepEqual(row(1500).taken, []); assert.deepEqual(row(1400).taken, ['no-names']); assert.deepEqual(row(1200).taken, ['no-names', 'under']);
});
test('narrow: the disk goes first, then the memory, then the words; what made room brings the bar back beside its size', () => {
  for (const room of [1050, 900, 640, 500]) { const r = row(room); assert.equal(r.over(), false); assert.deepEqual([...r.on].sort(), [...r.taken].sort()); if (r.on.has('no-ram')) assert.ok(r.on.has('no-disk')); if (r.on.has('signs')) assert.ok(r.on.has('no-ram')); }
  assert.ok(!row(1090).on.has('under') || row(1090).on.has('no-disk'));
});

test('every sign taken from the kit is in its sheet', () => {
  const at = (p) => readFileSync(new URL('../../../' + p, import.meta.url), 'utf8'), source = at('src/Remote/Pages/Sessions/session-signs.js'), sheet = at('base/src/Base.Ui/Kit/icons.svg');
  const names = [...source.slice(source.indexOf('const KIT'), source.indexOf('const SHAPES')).matchAll(/: '([a-z-]+)'/g)].map((m) => m[1]);
  assert.ok(names.length > 40); for (const n of names) assert.ok(sheet.includes(`id="${n}"`), n);
});
