// Taking a kept session back: the choice, the confirm only for a session watched elsewhere, and the flow.
import test from 'node:test';
import assert from 'node:assert/strict';
import { keptItems, chooseKept, minutesSince, offerKept } from '../../../src/Remote/Pages/Sessions/kept-take.js';

const k = (o) => ({ id: 'h1', name: 'PC', since: '2026-12-13T10:00:00Z', unwatchedSince: '2026-12-13T10:05:00Z', device: 'Firefox', own: false, ...o });

test('items: bad rows are dropped, dates become numbers', () => {
  const items = keptItems({ sessions: [k({}), { id: '' }, null, { name: 'x' }] });
  assert.equal(items.length, 1);
  assert.equal(items[0].since, Date.parse('2026-12-13T10:00:00Z'));
  assert.deepEqual(keptItems(null), []);
  assert.deepEqual(keptItems({ sessions: 'x' }), []);
});
test('nothing kept: no offer', () => assert.equal(chooseKept([]), null));
test('the own session of this browser comes first, then the newest', () => {
  const a = keptItems({ sessions: [k({ id: 'old', since: '2026-12-13T09:00:00Z' }), k({ id: 'new', since: '2026-12-13T11:00:00Z' }), k({ id: 'mine', since: '2026-12-13T08:00:00Z', own: true })] });
  assert.equal(chooseKept(a).item.id, 'mine');
  assert.equal(chooseKept(a.filter((x) => x.id !== 'mine')).item.id, 'new');
  assert.equal(chooseKept(a).count, 3);
});
test('a session nobody watches or that is mine is taken without confirm; one watched elsewhere needs it', () => {
  assert.equal(chooseKept(keptItems({ sessions: [k({})] })).watched, false);
  assert.equal(chooseKept(keptItems({ sessions: [k({ unwatchedSince: null, own: true })] })).watched, false);
  assert.equal(chooseKept(keptItems({ sessions: [k({ unwatchedSince: null })] })).watched, true);
});
test('minutes are at least one', () => assert.equal(minutesSince(1000, 2000), 1) || assert.equal(minutesSince(0, 600000), 10));

const flow = (list, answer, takeReply) => {
  const calls = [], said = [], opened = [];
  const d = {
    connId: 'c1', failedText: 'gone',
    door: async (m, p, b) => { calls.push([m, p, b]); if (m === 'GET') return { ok: true, data: { sessions: list } }; if (p.endsWith('/take')) return takeReply; return { ok: true, data: {} }; },
    ask: async () => answer, open: (t) => opened.push(t), say: (x) => said.push(x),
  };
  return { d, calls, said, opened };
};
test('flow: none kept -> new, nothing asked', async () => {
  const f = flow([], 'take', null);
  assert.equal(await offerKept(f.d), 'new');
  assert.equal(f.calls.length, 1);
});
test('flow: take back opens the ticket and sends confirm only for a watched one', async () => {
  const f = flow([k({ unwatchedSince: null })], 'take', { ok: true, data: { ticket: 'T1' } });
  assert.equal(await offerKept(f.d), 'taken');
  assert.deepEqual(f.opened, ['T1']);
  assert.deepEqual(f.calls[1], ['POST', '/api/remote/kept/take', { id: 'h1', confirm: true }]);
  const g = flow([k({})], 'take', { ok: true, data: { ticket: 'T2' } });
  await offerKept(g.d);
  assert.equal(g.calls[1][2].confirm, false);
});
test('flow: a session gone meanwhile says so and goes on new', async () => {
  const f = flow([k({})], 'take', { ok: false, data: {} });
  assert.equal(await offerKept(f.d), 'new');
  assert.deepEqual(f.said, ['gone']);
});
test('flow: start new ends the kept one', async () => {
  const f = flow([k({})], 'new', null);
  assert.equal(await offerKept(f.d), 'new');
  assert.deepEqual(f.calls[1], ['POST', '/api/remote/kept/end', { id: 'h1' }]);
});
test('an own session that waits comes back without a question; one still watched is waited for after a reload, and asked about in a second tab', async () => {
  const f = flow([k({ own: true })], 'never asked', { ok: true, data: { ticket: 'T3' } });
  f.d.ask = async () => assert.fail('asked');
  assert.equal(await offerKept(f.d), 'taken');
  assert.equal(f.calls[1][2].confirm, false);
  let asked = 0, slept = 0;
  const g = flow([k({ own: true, unwatchedSince: null })], 'take', { ok: true, data: { ticket: 'T4' } });
  Object.assign(g.d, { reloaded: true, sleep: async () => { slept++; }, ask: async () => { asked++; return 'take'; } });
  assert.equal(await offerKept(g.d), 'taken');
  assert.equal(slept, 4); assert.equal(asked, 1);
  slept = 0; g.d.reloaded = false;
  await offerKept(g.d);
  assert.equal(slept, 0); assert.equal(asked, 2);
});
