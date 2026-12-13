import test from 'node:test';
import assert from 'node:assert/strict';
import { matchItems, parseUri, baseDomain, isSafeRegex, compileUriRegex, MATCH } from '../../../src/Remote/Pages/Vault/match.js';

const login = (id, name, username, uris, extra = {}) => ({ id, name, type: 'login', deletedDate: null, login: { username, password: 'x', totp: null, uris: uris.map((u) => (typeof u === 'string' ? { uri: u, match: null } : u)) }, ...extra });
const ids = (r) => r.map((m) => m.item.id);

test('parseUri: schemes, user, port, ip, ipv6, plain host', () => {
  assert.deepEqual(parseUri('rdp://Host.Example.com:3390'), { scheme: 'rdp', user: null, host: 'host.example.com', port: 3390, rest: '' });
  assert.deepEqual(parseUri('ssh://alice@192.0.2.5'), { scheme: 'ssh', user: 'alice', host: '192.0.2.5', port: null, rest: '' });
  assert.deepEqual(parseUri('192.0.2.5'), { scheme: null, user: null, host: '192.0.2.5', port: null, rest: '' });
  assert.deepEqual(parseUri('server.example.com:22'), { scheme: null, user: null, host: 'server.example.com', port: 22, rest: '' });
  assert.equal(parseUri('https://www.example.com/login?x=1').rest, '/login?x=1');
  assert.equal(parseUri('rdp://[2001:db8::1]:3389').host, '2001:db8::1');
  assert.equal(parseUri(''), null);
});

test('baseDomain: two labels, three for co.uk style, ips whole', () => {
  assert.equal(baseDomain('a.b.example.com'), 'example.com');
  assert.equal(baseDomain('www.example.co.uk'), 'example.co.uk');
  assert.equal(baseDomain('192.0.2.5'), '192.0.2.5');
  assert.equal(baseDomain('nas'), 'nas');
});

const T = { host: 'build.example.com', port: 3389, protocol: 'rdp', user: 'admin' };

test('domain (default): same host and sibling hosts of one domain; other domains and ips do not', () => {
  const items = [login('a', 'A', 'u', ['https://www.example.com']), login('b', 'B', 'u', ['build.example.com']), login('c', 'C', 'u', ['https://example.org']), login('d', 'D', 'u', ['192.0.2.5'])];
  assert.deepEqual(ids(matchItems(items, T)), ['b', 'a']);
  assert.deepEqual(ids(matchItems(items, { host: '192.0.2.5', protocol: 'ssh' })), ['d']);
  assert.deepEqual(ids(matchItems(items, { host: '192.0.2.6', protocol: 'ssh' })), []);
});

test('host: exact host, and the port must agree when the uri has one', () => {
  const items = [login('a', 'A', 'u', [{ uri: 'rdp://build.example.com:3389', match: MATCH.host }]), login('b', 'B', 'u', [{ uri: 'rdp://build.example.com:3390', match: MATCH.host }]), login('c', 'C', 'u', [{ uri: 'www.example.com', match: MATCH.host }])];
  assert.deepEqual(ids(matchItems(items, T)), ['a']);
  assert.deepEqual(ids(matchItems(items, { ...T, port: undefined })), ['a']); // default port of rdp
});

test('starts with and exact work on the target as rdp://host:port', () => {
  const items = [login('a', 'A', 'u', [{ uri: 'rdp://build', match: MATCH.startsWith }]), login('b', 'B', 'u', [{ uri: 'rdp://build.example.com:3389/', match: MATCH.exact }]), login('c', 'C', 'u', [{ uri: 'rdp://build.example.com', match: MATCH.exact }]), login('d', 'D', 'u', [{ uri: 'rdp://other', match: MATCH.startsWith }])];
  assert.deepEqual(ids(matchItems(items, T)).sort(), ['a', 'b', 'c']);
});

test('regex: matches, invalid regex and over-long regex are ignored', () => {
  const items = [login('a', 'A', 'u', [{ uri: '^rdp://build\\.', match: MATCH.regex }]), login('b', 'B', 'u', [{ uri: '([', match: MATCH.regex }]), login('c', 'C', 'u', [{ uri: 'a'.repeat(300), match: MATCH.regex }])];
  assert.deepEqual(ids(matchItems(items, T)), ['a']);
});

test('never: an item with that type does not match, even by host', () => {
  const items = [login('a', 'A', 'u', [{ uri: 'build.example.com', match: MATCH.never }])];
  assert.deepEqual(matchItems(items, T), []);
});

test('protocol: an ssh uri does not serve an rdp connection; a web uri of the same host does', () => {
  const items = [login('a', 'A', 'u', ['ssh://build.example.com']), login('b', 'B', 'u', ['https://build.example.com/admin'])];
  assert.deepEqual(ids(matchItems(items, T)), ['b']);
  assert.deepEqual(ids(matchItems(items, { ...T, protocol: 'ssh' })), ['a', 'b']);
});

test('ranking: scheme and port and user lift an item; ties are by name', () => {
  const items = [
    login('web', 'Web', 'other', ['https://build.example.com']),
    login('plain', 'Plain', 'other', ['build.example.com']),
    login('rdp', 'Rdp', 'other', ['rdp://build.example.com']),
    login('rdpuser', 'Rdp with user', 'ADMIN', ['rdp://build.example.com:3389']),
    login('zz', 'Zz', 'other', ['build.example.com']),
  ];
  const r = matchItems(items, T);
  assert.deepEqual(ids(r), ['rdpuser', 'rdp', 'plain', 'web', 'zz']);
  assert.equal(r[0].item.id, 'rdpuser');
  assert.equal(r[1].item.id, 'rdp');
  assert.ok(r[0].score > r[1].score && r[1].score > r[2].score);
  // user in the uri (ssh://user@host) counts too
  const s = matchItems([login('x', 'X', 'nobody', ['ssh://root@192.0.2.9']), login('y', 'Y', 'nobody', ['ssh://192.0.2.9'])], { host: '192.0.2.9', protocol: 'ssh', user: 'root' });
  assert.deepEqual(ids(s), ['x', 'y']);
});

test('remembered item comes first, even when nothing else fits it; one or several ids', () => {
  const items = [login('a', 'A', 'u', ['rdp://build.example.com:3389']), login('m', 'Remembered', 'u', ['unrelated.example.net']), login('n', 'Note', null, [], { type: 'note', login: null })];
  const r = matchItems(items, T, { remembered: 'm' });
  assert.deepEqual(ids(r), ['m', 'a']);
  assert.equal(r[0].remembered, true);
  assert.equal(r[0].how, 'remembered');
  assert.deepEqual(ids(matchItems(items, T, { remembered: ['a', 'm'] })), ['a', 'm']);
  assert.deepEqual(ids(matchItems(items, T, { remembered: 'gone' })), ['a']);
});

test('deleted items, notes and empty targets give nothing', () => {
  const items = [login('a', 'A', 'u', ['build.example.com'], { deletedDate: '2026-01-01T00:00:00Z' })];
  assert.deepEqual(matchItems(items, T), []);
  assert.deepEqual(matchItems([login('b', 'B', 'u', ['x.example.com'])], { host: '', protocol: 'rdp' }), []);
  assert.deepEqual(matchItems(undefined, T), []);
});

test('defaultMatch can be changed (host instead of domain)', () => {
  const items = [login('a', 'A', 'u', ['https://www.example.com'])];
  assert.deepEqual(ids(matchItems(items, T)), ['a']);
  assert.deepEqual(matchItems(items, T, { defaultMatch: MATCH.host }), []);
});

test('regex: nested repetition, repeated alternation and the like are refused; ordinary patterns still work', () => {
  for (const bad of ['(a+)+', '(a*)*', '(a|a)*', '(a+){2,}', '(?:a+)+$', '((a+))+', '([a-z]+)*x', '(a|b)+', '(\\d+\\.?)+', '(.?){30}.{30}', '(a?){30}a{30}', '(a+)?b', '(x{1,5}){1,5}', '(a|b){2}', '(?:a*)*', '(a+?)+']) assert.equal(isSafeRegex(bad), false, bad);
  for (const ok of ['^rdp://build\\.', 'host-(1|2)\\.example\\.com', '(\\d+)\\.example', '^ssh://[a-z0-9.-]+:22$', '(foo)bar', '\\(a+\\)+', '[(+*]+', '(a){2}']) assert.equal(isSafeRegex(ok), true, ok);
  assert.equal(isSafeRegex('(.?){30}.{30}'), false, 'a ? and a fixed {n} are quantifiers too');
  assert.equal(isSafeRegex('.*.*.*.*.*.*.*.*.*.*!'), false, 'ten .* in a row');
  assert.equal(isSafeRegex('a?'.repeat(30) + 'a'.repeat(30)), false, 'thirty optional atoms');
  for (const bad of ['.*.*', '.+.*x', '\\d+\\w*', '[a-z]*[0-9]+', 'a*a*', 'a??a??', '.{1,5}.{2,}', '.*a.*a.*a.*a!', 'a?a?a?a?a?a?a?a?a?b?c?d?']) assert.equal(isSafeRegex(bad), false, bad);
  for (const ok of ['^rdp://.*\\.example\\.com:.*', 'a*b*', '.{30}', '(?:foo|bar)\\.example', '^(ssh|rdp)://host-\\d{2}\\.example\\.com:\\d+$', 'x?y?z?', '(?<h>a)b', '\\bbuild\\b']) assert.equal(isSafeRegex(ok), true, ok);
  assert.equal(isSafeRegex('(a'), false, 'unbalanced');
  assert.equal(isSafeRegex('a)'), false, 'unbalanced');
});

test('regex: the patterns of the review do not hang the page', () => {
  const t0 = Date.now();
  const items = ['(.?){30}.{30}', '.*.*.*.*.*.*.*.*.*.*!'].map((uri, n) => login('r' + n, 'R', 'u', [{ uri, match: MATCH.regex }]));
  assert.deepEqual(matchItems(items, { host: 'server.example.com', port: 3389, protocol: 'rdp', user: 'admin' }), []);
  assert.ok(Date.now() - t0 < 200);
  assert.equal(compileUriRegex('(.?){30}.{30}'), null);
  assert.equal(compileUriRegex('.*.*.*.*.*.*.*.*.*.*!'), null);
});

test('regex: a catastrophic pattern is not run against a host that would make it explode, and a compiled pattern is reused', () => {
  const evil = login('e', 'E', 'u', [{ uri: '^(a+)+$', match: MATCH.regex }]);
  const target = { host: 'a'.repeat(30) + '!', protocol: 'rdp' };
  const t0 = Date.now();
  assert.deepEqual(matchItems([evil], target), []);
  assert.ok(Date.now() - t0 < 200, 'refused at once instead of running for seconds');
  assert.equal(compileUriRegex('^rdp://build\\.'), compileUriRegex('^rdp://build\\.'), 'one compiled pattern per text');
  assert.equal(compileUriRegex('(a+)+'), null);
  assert.equal(compileUriRegex('['), null);
  assert.equal(compileUriRegex('a'.repeat(201)), null);
});
