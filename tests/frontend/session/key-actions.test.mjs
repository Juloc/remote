// The readable names of the actions of a key and the letter of a chip (no browser): node --test tests/frontend
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { actionLabelKey, actionChoices, ACTION_LABELS } from '../../../src/Remote/Pages/Sessions/key-actions.js';
import { chipLetter } from '../../../src/Remote/Pages/Sessions/remote-apps.js';

test('actionLabelKey: known actions give a text key, ignoring case; an unknown word gives null', () => {
  assert.equal(actionLabelKey('pastetext'), 'rs.js.keyrows.a_pastetext');
  assert.equal(actionLabelKey('ZoomIn'), 'rs.js.keyrows.a_zoomin');
  assert.equal(actionLabelKey('nothing'), null);
  assert.equal(actionLabelKey('constructor'), null);
  assert.equal(actionLabelKey(undefined), null);
});

test('actionChoices: only offered known actions, in the fixed order', () => {
  const c = actionChoices(['zoomout', 'keyboard', 'mystery', 'clip']);
  assert.deepEqual(c.map((x) => x.value), ['keyboard', 'clip', 'zoomout']);
  assert.deepEqual(actionChoices(null), []);
});

test('every action has a text in German and English', () => {
  for (const f of ['de', 'en']) {
    const txt = readFileSync(new URL(`../../../src/Remote/Texts/${f}.txt`, import.meta.url), 'utf8');
    for (const k of Object.values(ACTION_LABELS)) assert.match(txt, new RegExp('^' + k.replace(/\./g, '\\.') + ' = .+', 'm'), f + ' ' + k);
  }
});

test('chipLetter: the first letter of the name in capitals, else of the window title, else ?', () => {
  assert.equal(chipLetter({ name: 'files', windows: [] }), 'F');
  assert.equal(chipLetter({ name: 'Xfce Terminal', windows: [] }), 'X');
  assert.equal(chipLetter({ name: '  "ärger"', windows: [] }), 'Ä');
  assert.equal(chipLetter({ name: '', windows: [{ title: '- notes.txt' }] }), 'N');
  assert.equal(chipLetter({ name: '?', windows: [] }), '?');
  assert.equal(chipLetter({ name: '', windows: [] }), '?');
  assert.equal(chipLetter(null), '?');
  assert.equal(chipLetter({ name: '7zip', windows: [] }), '7');
});
