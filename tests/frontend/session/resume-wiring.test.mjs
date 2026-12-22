// The page must tell Resume about the first picture, else no session is ever taken back after a broken line (it was missing until 22 Dec), and an end with a reason must cancel the planned try.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Resume } from '../../../src/Remote/Pages/Sessions/resume.js';

const page = readFileSync(new URL('../../../src/Remote/Pages/Sessions/SessionPage.js', import.meta.url), 'utf8');
const stream = readFileSync(new URL('../../../src/Remote/Pages/Sessions/stream.js', import.meta.url), 'utf8');

test('resume: usable only after a picture, for the kept time after the break, and never after a refusal', () => {
  let now = 1000;
  const r = new Resume(() => now);
  r.offered('token', 300);
  assert.equal(r.usable(), false);
  r.confirm(); assert.equal(r.usable(), true);
  r.lost(); now += 294_000; assert.equal(r.usable(), true);
  now += 2_000; assert.equal(r.usable(), false);
  r.connected(); assert.equal(r.usable(), true);
  r.refused(); assert.equal(r.usable(), false);
});
test('resume: the page confirms at the first picture of every connection', () => {
  assert.match(page, /c\.onpicture = \(\) => \{ if \(client === c\) resume\.confirm\(\); \}/);
  assert.match(stream, /if \(!this\.drawn && this\.onpicture\) this\.onpicture\(\);/);
});
test('resume: an end with a reason cancels the try that the close planned', () => {
  const onError = page.slice(page.indexOf('function onError('));
  const cancel = onError.indexOf('clearTimeout(retryTimer); resume.reset()');
  assert.ok(cancel > onError.indexOf('code === 520') && cancel < onError.indexOf('isLoginError(code)'));
});
