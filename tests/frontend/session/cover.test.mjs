// The page behind a session becomes inert and is given back (no browser, a small tree of plain objects): node --test tests/frontend
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pageBehind, coverPage } from '../../../src/Remote/Pages/Sessions/cover.js';

const node = (tagName, children = [], extra = {}) => { const n = { tagName, children, inert: false, parentElement: null, ...extra }; for (const c of children) c.parentElement = n; return n; };

function tree() {
  const root = node('DIV');
  const main = node('MAIN', [root]);
  const header = node('HEADER'), nav = node('NAV'), script = node('SCRIPT');
  const body = node('BODY', [header, main, nav, script]);
  const html = node('HTML', [body]);
  return { root, main, header, nav, script, body, html };
}

test('pageBehind: the siblings along the way up, never the session or its ancestors, no scripts', () => {
  const t = tree();
  const sibling = node('ASIDE'); t.main.children.push(sibling); sibling.parentElement = t.main;
  const behind = pageBehind(t.root);
  assert.deepEqual(new Set(behind), new Set([sibling, t.header, t.nav]));
  assert.ok(!behind.includes(t.root) && !behind.includes(t.main) && !behind.includes(t.script));
});

test('coverPage: the page behind is inert, release gives it back, and what was inert before stays inert', () => {
  const t = tree();
  t.nav.inert = true;                       // somebody else made it inert
  const c = coverPage(t.root);
  assert.equal(t.header.inert, true); assert.equal(t.nav.inert, true); assert.equal(t.root.inert, false); assert.equal(t.main.inert, false);
  c.release();
  assert.equal(t.header.inert, false); assert.equal(t.nav.inert, true);
  c.cover();                                // back from the cache
  assert.equal(t.header.inert, true);
  c.release(); c.release();
  assert.equal(t.header.inert, false);
});
