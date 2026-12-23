// What is typed or copied from the vault, and the hook that hears of it first (the clipboard history keeps such a text out).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createActions } from '../../../src/Remote/Pages/Vault/vault-actions.js';
import { installDom } from './fake-dom.mjs';

installDom();
const item = { id: '1', name: 'Office', login: { username: 'admin', password: 'pw-made-up', totp: 'x' } };

function setup({ fail = () => false, unlocked = true } = {}) {
  const log = [], said = [];
  const act = createActions({
    session: { touch: () => unlocked, totp: async () => ({ code: '482913', secondsLeft: 20 }) },
    target: { connected: () => true, type: async (t) => { log.push('type ' + t); return true; } },
    toasts: { flash: (t) => said.push(t), code: (t) => said.push(t) },
    onSecret: async (t) => { log.push('secret ' + t); await null; if (fail(t)) throw new Error('history down'); log.push('cleared ' + t); },
    write: async (t) => { log.push('copy ' + t); return { ok: true }; },
    clip: { wrote: () => {}, clear: () => {} },
    locked: () => log.push('locked'), done: () => log.push('done'), answered: () => log.push('answered'),
  });
  return { act, log, said };
}

test('the hook is awaited before every text that is typed or copied', async () => {
  const { act, log } = setup();
  await act.typePassword(item);
  assert.deepEqual(log, ['secret pw-made-up', 'cleared pw-made-up', 'type pw-made-up', 'done', 'answered', 'secret 482913', 'cleared 482913', 'copy 482913']);
  log.length = 0;
  await act.typeUser(item); await act.typeCode(item); await act.copyField('hidden-made-up', 'no_value'); await act.copyTotp(item);
  for (const [i, line] of log.entries()) {
    const m = /^(type|copy) (.*)$/.exec(line);
    if (m) assert.equal(log[i - 1], 'cleared ' + m[2], line);
  }
  assert.equal(log.filter((l) => /^(type|copy) /.test(l)).length, 4);
});

test('a failing hook stops typing and copying, and says so', async () => {
  const { act, log, said } = setup({ fail: () => true });
  await act.typePassword(item); await act.typeUser(item); await act.typeCode(item); await act.copyField(item.login.password, 'no_password'); await act.copyTotp(item);
  assert.deepEqual(log.filter((l) => !l.startsWith('secret ')), []);
  assert.equal(said.length, 5);
  assert.ok(said.every((t) => t === 'Stopped, so that it does not end up in the history.'));
});

test('a failing hook for the code after typing: the password is in, the code is not copied', async () => {
  const { act, log, said } = setup({ fail: (t) => t === '482913' });
  await act.typePassword(item);
  assert.ok(log.includes('type pw-made-up') && !log.includes('copy 482913'));
  assert.equal(said.at(-1), 'Password inserted. Stopped, so that it does not end up in the history.');     // the last toast is the one that stays
});

test('without a hook nothing changes, and a locked vault does nothing', async () => {
  const written = [];
  const act = createActions({ session: { touch: () => true }, target: {}, toasts: { flash: () => {} }, write: async (t) => { written.push(t); return { ok: true }; }, clip: { wrote: () => {} }, locked() {}, done() {}, answered() {} });
  await act.copyField('user-made-up', 'no_user');
  assert.deepEqual(written, ['user-made-up']);
  const locked = setup({ unlocked: false });
  await locked.act.typePassword(item);
  assert.deepEqual(locked.log, ['locked']);
});
