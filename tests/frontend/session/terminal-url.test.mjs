import test from 'node:test';
import assert from 'node:assert/strict';
import { findLastUrl } from '../../../src/Remote/Pages/Sessions/terminal-url.js';
import { entriesOf } from '../../../src/Remote/Pages/Sessions/session-actions.js';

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
test('the terminal part has "Open address" after Copy and Paste', () => {
  const ids = entriesOf('term', { kind: 'ssh', device: 'phone' }).map((x) => x.id);
  assert.ok(ids.indexOf('openUrl') > ids.indexOf('paste'));
});
