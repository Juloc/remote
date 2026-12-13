import test from 'node:test';
import assert from 'node:assert/strict';
import { findLastUrl } from '../../../src/Remote/Pages/Sessions/terminal-url.js';
import { terminalMenuKeys, MAX_MENU_ROWS } from '../../../src/Remote/Pages/Sessions/session-parts.js';

test('a wrapped address is joined over its lines', () => {
  const lines = [{ text: 'Open this:', wrapped: false }, { text: 'https://example.com/oauth/authorize?code=true&client_id=abc', wrapped: false }, { text: '&redirect_uri=x&state=y', wrapped: true }, { text: 'Paste code:', wrapped: false }];
  assert.equal(findLastUrl(lines), 'https://example.com/oauth/authorize?code=true&client_id=abc&redirect_uri=x&state=y');
});
test('the last address wins and trailing punctuation goes', () => {
  assert.equal(findLastUrl([{ text: 'a https://a.example.com/1', wrapped: false }, { text: 'see https://b.example.com/2.', wrapped: false }]), 'https://b.example.com/2');
});
test('no address gives null', () => {
  assert.equal(findLastUrl([{ text: 'http://plain.example.com', wrapped: false }, { text: 'nothing', wrapped: false }]), null);
  assert.equal(findLastUrl([]), null);
});
test('the terminal menu has "Open address" between Search and the vault, at most 15 rows', () => {
  const k = terminalMenuKeys({ vault: true });
  assert.ok(k.indexOf('openUrl') === k.indexOf('search') + 1 && k.indexOf('vault') === k.indexOf('openUrl') + 1);
  assert.ok(k.length <= MAX_MENU_ROWS);
  assert.equal(k.length, 14);
});
