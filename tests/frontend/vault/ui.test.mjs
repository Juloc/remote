// The vault in the panel and the suggestion over the picture, with a small fake DOM (fake-dom.mjs) and a made-up session: what is drawn, what a press does and where the focus is afterwards.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mountVault } from '../../../src/Remote/Pages/Vault/vault-ui.js';
import { matchItems } from '../../../src/Remote/Pages/Vault/match.js';
import { installDom, all, byClass, byKey, settle, El } from './fake-dom.mjs';

const doc = installDom();
const pwd = (id, name, username, extra = {}) => ({ id, name, type: 'login', notes: null, fields: [], login: { username, password: 'pw-' + id, totp: null, uris: [{ uri: 'rdp://192.0.2.10', match: null }], ...extra } });
const other = { id: 'm', name: 'Mail', type: 'login', notes: null, fields: [], login: { username: 'post', password: 'pw-m', totp: null, uris: [] } };
const items = () => [pwd('a', 'Office admin', 'admin', { totp: 'x' }), pwd('b', 'Office domain', 'domain'), other, { id: 'n', name: 'Wifi', type: 'note', notes: 'note text', fields: [], login: null }];

function fakeSession({ unlocked = true, pin = false } = {}) {
  const listeners = new Set();
  const s = {
    unlocked, items: unlocked ? items() : [], email: 'konto@example.com', lastError: null,
    pinTried: [],
    lock: { settings: () => ({ timeoutMinutes: 15 }) },
    on: (fn) => listeners.add(fn),
    emit: (k) => listeners.forEach((f) => f(k)),
    matches: (target, remembered) => matchItems(s.items, target, { remembered: remembered || [] }),
    pinAvailable: () => pin, biometricAvailable: () => false,
    touch: () => s.unlocked, canEdit: () => true,
    totp: async (item) => (item.login.totp ? { code: '482913', secondsLeft: 12 } : null),
    init: async () => true,
    lockNow: () => { s.unlocked = false; s.items = []; s.emit('locked'); },
    unlockWithPin: async (p) => { s.pinTried.push(p); s.unlocked = true; s.items = items(); s.emit('unlocked'); return { status: 'ok' }; },
    expirePending() {}, checkLock: () => false, msUntilLock: () => 300000, cancelPending() {}, storageChanged() {},
  };
  return s;
}

/** The page: a root, a panel handle like side-panel.js gives, the machine. */
async function mount({ session = fakeSession(), onSecret } = {}) {
  const root = new El('div', doc), body = new El('div', doc), head = new El('div', doc), stage = new El('div', doc);
  const log = [];
  let hooks = {}, open = false, vault = null;
  const host = {
    body, isOpen: () => open, hasFocus: () => !!all(body, (n) => n === doc.activeElement).length,
    open: () => { if (!open) { open = true; hooks.onOpen?.({}); } return true; },
    close: () => { if (open) { open = false; hooks.onClose?.(); } return true; },
    done: () => log.push('done'), hooks: (h) => { hooks = h; }, setBadge() {}, setActions: (...n) => head.replaceChildren(...n),
  };
  vault = mountVault({
    root, host, stage, session, onSecret,
    config: { origin: 'https://vault.example.com', host: '192.0.2.10', port: 3389, kind: 'rdp', user: '', itemId: '', name: 'Office PC' },
    target: { connected: () => true, type: async (t) => { log.push('type ' + t); return true; }, focus: () => log.push('focus') },
    remember: async (id) => { log.push('remember ' + id); return true; },
    write: async (t) => { log.push('copy ' + t); return { ok: true }; },
  });
  await settle();
  const sug = () => byClass(root, 'vt-sug')[0];
  const done = () => { session.lockNow(); vault.close(false, true); };          // the lock ends the toasts and the 60 s of the clipboard
  return { vault, host, root, body, head, log, session, sug, done };
}
const heads = (body) => byClass(body, 'vt-entry-head');
const expanded = (body) => heads(body).filter((h) => h.getAttribute('aria-expanded') === 'true').map((h) => h.dataset.f);

test('the list: fitting entries first with the first one unfolded, then all others folded; one at a time, the focus stays on the entry', async () => {
  const p = await mount();
  p.host.open(); await settle();
  assert.deepEqual(byClass(p.body, 'vt-label').map((n) => n.textContent), ['Matches Office PC', 'All']);
  assert.deepEqual(heads(p.body).map((h) => h.dataset.f), ['h:a', 'h:b', 'h:m', 'h:n']);
  assert.deepEqual(expanded(p.body), ['h:a']);
  assert.equal(byKey(p.body, 'c:a').textContent, '482 91312 s');
  byKey(p.body, 'h:m').focus(); byKey(p.body, 'h:m').click();
  assert.deepEqual(expanded(p.body), ['h:m']);
  assert.equal(doc.activeElement, byKey(p.body, 'h:m'));
  byKey(p.body, 'h:m').click();
  assert.deepEqual(expanded(p.body), []);
  p.done();
});

test('"Insert password" types it and gives the keyboard back; the code button types the code', async () => {
  const p = await mount();
  p.host.open(); await settle();
  byKey(p.body, 'pw:a').click(); await settle();
  assert.deepEqual(p.log, ['type pw-a', 'done', 'focus', 'copy 482913']);
  p.log.length = 0;
  byKey(p.body, 'c:a').click(); await settle();
  assert.deepEqual(p.log, ['type 482913', 'done', 'focus']);
  p.done();
});

test('"More" adds the rest in place; "Show" opens the entry and back returns to it; remember asks the page', async () => {
  const p = await mount();
  p.host.open(); await settle();
  byKey(p.body, 'm:a').click();
  assert.equal(byKey(p.body, 'm:a').getAttribute('aria-expanded'), 'true');
  for (const key of ['cu:a', 'cc:a', 'show:a', 'ed:a', 'rm:a']) assert.ok(byKey(p.body, key), key);
  byKey(p.body, 'rm:a').click(); await settle();
  assert.deepEqual(p.log, ['remember a']);
  byKey(p.body, 'show:a').click();
  assert.equal(doc.activeElement, byKey(p.body, 'back'));
  assert.equal(byClass(p.body, 'vt-headname')[0].textContent, 'Office admin');
  byKey(p.body, 'back').click();
  assert.equal(doc.activeElement, byKey(p.body, 'show:a'));
  p.done();
});

test('the lock button stands in the head while the vault is open; locked there is the PIN pad with a 0', async () => {
  const session = fakeSession({ pin: true });
  const p = await mount({ session });
  p.host.open(); await settle();
  assert.equal(p.head.children.length, 1);
  p.head.children[0].click();
  assert.equal(p.head.children.length, 0);
  assert.ok(byKey(p.body, 'pin:0') && byKey(p.body, 'pin:back'));
  assert.equal(byKey(p.body, 'go').disabled, true);
  for (const d of '1020') byKey(p.body, 'pin:' + d).click();
  assert.equal(byClass(p.body, 'vt-dot').filter((n) => n.classList.contains('on')).length, 4);
  byKey(p.body, 'go').click(); await settle();
  assert.deepEqual(session.pinTried, ['1020']);
  assert.ok(heads(p.body).length);
  p.done();
});

test('the suggestion: comes with the question, lists several entries, types and goes, goes with the line and by the cross', async () => {
  const p = await mount();
  assert.equal(p.sug().hidden, true);
  p.vault.prompt();
  assert.equal(p.sug().hidden, false);
  assert.equal(byClass(p.sug(), 'vt-sug-text')[0].textContent, 'Password of “Office admin”');
  byKey(p.sug(), 'more').click();
  assert.ok(byKey(p.sug(), 'i:a') && byKey(p.sug(), 'i:b'));
  byKey(p.sug(), 'i:b').click(); await settle();
  assert.ok(p.log.includes('type pw-b'));
  assert.equal(p.sug().hidden, true);
  p.vault.prompt();                                  // the same question
  assert.equal(p.sug().hidden, true);
  p.vault.promptOver(); p.vault.prompt();
  byKey(p.sug(), 'x').click();
  assert.equal(p.sug().hidden, true);
  p.vault.promptOver(); p.vault.prompt(); p.vault.promptOver();
  assert.equal(p.sug().hidden, true);
  p.done();
});

test('a locked vault: the suggestion offers unlocking, the panel opens and goes again, the suggestion is there', async () => {
  const p = await mount({ session: fakeSession({ unlocked: false, pin: true }) });
  p.vault.prompt();
  assert.equal(byKey(p.sug(), 'unlock').textContent, 'Unlock the vault');
  byKey(p.sug(), 'unlock').click();
  assert.equal(p.host.isOpen(), true);
  for (const d of '2468') byKey(p.body, 'pin:' + d).click();
  byKey(p.body, 'go').click(); await settle();
  assert.equal(p.host.isOpen(), false);
  assert.ok(byKey(p.sug(), 'insert'));
  p.done();
});

test('a failing hook: the suggestion types nothing', async () => {
  const p = await mount({ onSecret: async () => { throw new Error('no'); } });
  p.vault.prompt();
  byKey(p.sug(), 'insert').click(); await settle();
  assert.deepEqual(p.log, []);
  p.done();
});
