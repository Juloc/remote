// What the menu of the terminal asks of the page (no browser): node --test tests/frontend.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTermActions } from '../../../src/Remote/Pages/Sessions/term-actions.js';

const answer = (data, ok = true) => ({ ok, status: ok ? 200 : 404, json: async () => data });
const listing = { path: '/home/a', entries: [{ name: 'f.txt' }, { name: 'sub', isDirectory: true }, { name: 'ln', isLink: true }] };
function make(more = {}) {
  const log = { urls: [], notes: [], saved: [], folders: [], secrets: [], puts: [], pasted: [] };
  const view = { connected: true, cwd: '/w', paste: (x) => log.pasted.push(x), term: { buffer: { active: { type: 'normal' } }, modes: {} } };
  const actions = createTermActions({
    conn: 'c1', person: 'p1', view: () => view, say: (x) => log.notes.push(x), showFolder: (f) => log.folders.push(f), pins: { add: async () => ({ ok: true }) }, secret: (x) => log.secrets.push(x),
    peers: { list: () => [{ key: 'me', self: true, href: '/session/x/terminal', name: 'me' }, { key: 'k1', href: '/session/y/terminal?a=1', name: 'Build' }, { key: 'k2', href: '/session/z', name: 'PC' }], ask: async () => {}, put: (k, m) => log.puts.push([k, m]) },
    fetch: async (url) => { log.urls.push(url); return url.includes('file-servers') ? answer({ writes: true, servers: [{ id: 'c1', name: 'me' }, { id: 'c2', name: 'NAS' }] }) : answer(listing); },
    save: (u) => log.saved.push(u), zip: (u) => u + '&report=r1', pause: 0, ...more,
  });
  return { actions, log, view };
}

test('a path is looked up in the listing of its folder', async () => {
  const { actions, log } = make();
  assert.deepEqual(await actions.stat('/home/a/f.txt'), { abs: '/home/a/f.txt', isDir: false, isLink: false });
  assert.match(log.urls.at(-1), /sftp\/c1\?op=list&path=%2Fhome%2Fa$/);
  assert.equal((await actions.stat('sub')).isDir, true);          // in the home folder
  assert.match(log.urls.at(-1), /path=$/);
  assert.equal((await actions.stat('/ln')).isLink, true);
  assert.match(log.urls.at(-1), /path=%2F$/);
  assert.equal(await actions.stat('/home/a/nothing'), null);
  assert.deepEqual(await actions.stat(''), { abs: '/home/a', isDir: true, isLink: false });
  assert.equal(await make({ fetch: async () => answer({}, false) }).actions.stat('/x'), null);
});

test('download and show folder', () => {
  const { actions, log } = make();
  actions.download({ stat: { abs: '/a/f', isDir: false } });
  actions.download({ stat: { abs: '/a/d', isDir: true } });
  assert.match(log.saved[0], /op=get&path=%2Fa%2Ff$/);
  assert.match(log.saved[1], /op=zip&path=%2Fa%2Fd&report=r1$/);          // a folder is watched (zip-watch.js), a file is not
  actions.show({ stat: { abs: '/a/f', isDir: false } }); actions.show({ stat: { abs: '/a/d', isDir: true } }); actions.show({ stat: { abs: '/f', isDir: false } }); actions.files();
  assert.deepEqual(log.folders, ['/a', '/a/d', '/', '/w']);
});

test('the other servers: not this one, none when writing is off or there is no list', async () => {
  assert.deepEqual(await make().actions.servers(), [{ id: 'c2', name: 'NAS' }]);
  assert.deepEqual(await make({ fetch: async () => answer({ writes: false, servers: [{ id: 'c2', name: 'x' }] }) }).actions.servers(), []);
  assert.deepEqual(await make({ fetch: async () => answer({}, false) }).actions.servers(), []);
});

test('a copy goes to the home folder; a taken name asks and keeps both', async () => {
  const calls = [];
  const copy = { copy: async (o) => { calls.push(o); return o.conflict ? { ok: true, id: 'j' } : { ok: false, code: 'files.exists', text: 'x' }; }, state: async () => ({ ok: true, state: 'done' }) };
  const { actions, log } = make({ copy, confirm: async () => true });
  await actions.copyTo('c2', { name: 'f', stat: { abs: '/a/f' } });
  assert.deepEqual(calls[0], { from: 'c1', path: '/a/f', to: 'c2', folder: '' });
  assert.equal(calls[1].conflict, 'keepBoth');
  assert.equal(log.notes.length, 2);
  const no = make({ copy, confirm: async () => false });
  calls.length = 0;
  await no.actions.copyTo('c2', { name: 'f', stat: { abs: '/a/f' } });
  assert.equal(calls.length, 1);
});

test('the other terminals of this browser, and a text to one of them', async () => {
  const { actions, log } = make();
  assert.deepEqual(await actions.terminals(), [{ key: 'k1', name: 'Build' }]);
  actions.insert('k1', 'ls\nrm x\n');
  assert.deepEqual(log.puts, [['k1', { person: 'p1', text: 'ls rm x' }]]);
  actions.insert('nobody', 'ls'); actions.insert('k1', '\n');
  assert.equal(log.puts.length, 1);
});

test('a text that arrives goes into the line, never with Enter, and only from the same person', () => {
  const { actions, log, view } = make();
  assert.equal(actions.receive({ person: 'other', text: 'ls' }), false);
  assert.equal(actions.receive({ person: 'p1', text: 7 }), false);
  assert.equal(actions.receive({ person: 'p1', text: 'ls\r' }), true);
  assert.deepEqual(log.pasted, ['ls']);
  assert.deepEqual(log.secrets, ['ls']);          // before the paste: a password prompt keeps it out of the history
  view.term.buffer.active.type = 'alternate';
  assert.equal(actions.receive({ person: 'p1', text: ':q!' }), false);
  view.term.modes.bracketedPasteMode = true;
  assert.equal(actions.receive({ person: 'p1', text: 'x' }), true);
  view.connected = false;
  assert.equal(actions.receive({ person: 'p1', text: 'x' }), false);
});
