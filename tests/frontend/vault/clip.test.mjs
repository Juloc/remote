import test from 'node:test';
import assert from 'node:assert/strict';
import { createClipboardGuard, CLEAR_AFTER_MS } from '../../../src/Remote/Pages/Vault/vault-clip.js';

/** Eine Zwischenablage, eine Uhr und ein Dokument als Attrappen. */
function rig({ canRead = true, readAllowed = 'granted', focus = true } = {}) {
  const r = { board: '', focus, writes: [], timers: new Map(), id: 0 };
  const nav = {
    clipboard: canRead ? { readText: async () => r.board } : {},
    permissions: { query: async () => { if (readAllowed === 'throws') throw new Error('unknown'); return { state: readAllowed }; } },
  };
  const doc = { hasFocus: () => r.focus };
  const write = async (t) => { if (!r.focus) return { ok: false, reason: 'nofocus' }; r.writes.push(t); r.board = t; return { ok: true }; };
  const setTimer = (fn, ms) => { const id = ++r.id; r.timers.set(id, { fn, ms }); return id; };
  const clearTimer = (id) => r.timers.delete(id);
  r.guard = createClipboardGuard({ write, nav, doc, setTimer, clearTimer });
  r.copy = (text) => { r.board = text; r.guard.wrote(text); };
  r.fire = async () => { const [id, t] = [...r.timers][0]; r.timers.delete(id); await t.fn(); await new Promise((x) => setImmediate(x)); };
  return r;
}

test('60 seconds after a copy the clipboard is emptied when it still holds what was copied', async () => {
  const r = rig();
  r.copy('s3cret');
  assert.equal([...r.timers.values()][0].ms, CLEAR_AFTER_MS);
  assert.equal(CLEAR_AFTER_MS, 60_000);
  await r.fire();
  assert.equal(r.board, '');
  assert.equal(r.guard.pending(), false);
});

test('something the person copied meanwhile is left alone (when reading is allowed)', async () => {
  const r = rig();
  r.copy('s3cret');
  r.board = 'my own text';
  assert.equal(await r.guard.clear(), 'kept');
  assert.equal(r.board, 'my own text');
  assert.deepEqual(r.writes, []);
});

test('a second copy restarts the timer and the first timer does nothing', async () => {
  const r = rig();
  r.copy('one');
  r.copy('two');
  assert.equal(r.timers.size, 1);
  await r.fire();
  assert.deepEqual(r.writes, ['']);
});

test('without permission to read, it is emptied without a check, but only while the page has the focus', async () => {
  for (const readAllowed of ['prompt', 'denied', 'throws']) {
    const r = rig({ readAllowed });
    r.copy('s3cret'); r.board = 'something else';
    assert.equal(await r.guard.clear(), 'cleared', readAllowed);
    assert.equal(r.board, '');
  }
  const noApi = rig({ canRead: false });
  noApi.copy('x');
  assert.equal(await noApi.guard.clear(), 'cleared');

  const r = rig({ readAllowed: 'denied', focus: false });
  r.copy('s3cret');
  assert.equal(await r.guard.clear(), 'later');
  assert.equal(r.board, 's3cret', 'nothing was written without focus');
  r.focus = true;
  assert.equal(await r.guard.retry(), 'cleared');
  assert.equal(r.board, '');
  assert.equal(await r.guard.retry(), 'none');
});

test('clear() on lock or when the page goes away empties at once, and does nothing when nothing was copied', async () => {
  const r = rig();
  assert.equal(await r.guard.clear(), 'none');
  r.copy('s3cret');
  assert.equal(await r.guard.clear(), 'cleared');
  assert.equal(r.timers.size, 0, 'the timer is gone');
  assert.equal(r.board, '');
});

test('wiring: every copy goes through the guard, a lock and leaving the page clear it', async () => {
  const { readFileSync } = await import('node:fs');
  const read = (f) => readFileSync(new URL('../../../src/Remote/Pages/Vault/' + f, import.meta.url), 'utf8');
  const actions = read('vault-actions.js'), ui = read('vault-ui.js');          // copying moved out of vault-ui.js with decision 41
  assert.match(actions, /async function copyText[\s\S]{0,200}clip\.wrote\(text\)/);
  assert.match(ui, /kind === 'locked'\) \{\s*act\.clip\.clear\(\)/);
  assert.match(ui, /'pagehide'[^\n]*act\.clip\.clear\(\)/);
  for (const f of ['vault-ui.js', 'vault-list-view.js', 'vault-detail-view.js', 'vault-suggest.js', 'vault-toast.js', 'vault-edit-view.js', 'vault-lock-view.js']) assert.doesNotMatch(read(f), /copyToDevice\(|writeText\(/, f + ' copies only through vault-actions.js');
});
