// The page scripts are served flat under /p/ (one folder for all pages), so an import that climbs a folder ('../Connections/x.js')
// is a 404 in the browser and the whole session falls back to its no-script notice (night of 13 Dec). Every page import stays './x.js'; the one exception is a part of the base, '../c/x.js' (served under /c/).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('../../../src/Remote/Pages/', import.meta.url).pathname;
const files = (dir) => readdirSync(dir).flatMap((n) => { const p = join(dir, n); return statSync(p).isDirectory() ? files(p) : p.endsWith('.js') ? [p] : []; });

test('page scripts import only from their own flat folder', () => {
  const bad = [];
  for (const f of files(root)) {
    for (const m of readFileSync(f, 'utf8').matchAll(/from\s+'(\.[^']*)'/g)) if (/^\.\.\/c\/[\w.-]+\.js$/.test(m[1])) continue; else if (!m[1].startsWith('./') || m[1].slice(2).includes('/')) bad.push(`${f.slice(root.length)}: ${m[1]}`);
  }
  assert.deepEqual(bad, []);
});
