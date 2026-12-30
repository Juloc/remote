// A folder download tells the page nothing by itself; the watch asks the report and says what the ZIP left out: node --test tests/frontend
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createZipWatch } from '../../../src/Remote/Pages/Sessions/zip-watch.js';

const answer = (status, data) => ({ ok: status < 300, status, json: async () => data });

async function run(...answers) {
  const said = [], asked = [], made = [];
  const watch = createZipWatch({ say: (text) => said.push(text), id: () => 'report-0001', sleep: async () => {}, fetch: async (url, init) => { asked.push({ url, ...init }); return answers.shift() || answer(404, {}); } });
  const address = watch('/api/remote/sftp/c?op=zip&path=%2Fa', () => made.push(true));
  for (let i = 0; i < 100 && answers.length; i++) await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
  return { address, said, asked, made: made.length };
}

test('the address carries the number and the report is asked until the ZIP is done', async () => {
  const { address, said, asked } = await run(answer(404, {}), answer(200, { state: 'running' }), answer(200, { state: 'done', leftOut: 2, links: 1 }));
  assert.equal(address, '/api/remote/sftp/c?op=zip&path=%2Fa&report=report-0001');
  assert.equal(asked.length, 3);
  assert.equal(asked[0].url, '/api/remote/zip/report-0001');
  assert.equal(asked[0].headers['X-Base'], '1');
  assert.equal(said.length, 1);
});

test('a whole ZIP says nothing, a failed one says why', async () => {
  assert.deepEqual((await run(answer(200, { state: 'done', leftOut: 0, links: 0 }))).said, []);
  assert.equal((await run(answer(200, { state: 'failed', error: 'files.zip_too_many' }))).said.length, 1);
});

test('a folder is listed as arrived only when its ZIP was made: also with entries left out, never when it was refused', async () => {
  assert.equal((await run(answer(200, { state: 'done', leftOut: 1, links: 0 }))).made, 1);
  assert.equal((await run(answer(200, { state: 'failed', error: 'files.zip_too_many' }))).made, 0);
});
