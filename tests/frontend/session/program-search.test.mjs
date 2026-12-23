import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addProgramSearch, SEARCH_FROM } from '../../../src/Remote/Pages/Sessions/program-button.js';

/* A list as the bars draw it: just enough of the DOM for the search field. */
function node(tag, cls = '') {
  return {
    tag, className: cls, children: [], style: {}, hidden: false, textContent: '', parentElement: null, listeners: {}, clicked: 0, focused: 0,
    classList: { contains: (c) => cls.split(' ').includes(c) },
    append(...n) { for (const c of n) { c.parentElement = this; this.children.push(c); } },
    insertBefore(n, at) { n.parentElement = this; this.children.splice(this.children.indexOf(at), 0, n); },
    setAttribute() {}, addEventListener(type, fn) { this.listeners[type] = fn; }, click() { this.clicked++; }, focus() { this.focused++; },
    querySelector(sel) { return this.children.find((c) => (sel === 'span' ? c.tag === 'span' : c.tag === 'input')) || null; },
  };
}
globalThis.document = { createElement: (tag) => node(tag), getElementById: () => null };

function menu(names) {
  const m = node('div', 'menu');
  for (const n of names) { const b = node('button', 'menu-item'), s = node('span'); s.textContent = n; b.append(s); m.append(b); }
  return { m, root: { querySelectorAll: () => m.children.filter((c) => c.tag === 'button') } };
}
const names = (n) => Array.from({ length: n }, (_, i) => 'App ' + String(i).padStart(2, '0'));
const texts = { search: 'Search', none: 'None' };
const key = (k, target) => ({ key: k, target, preventDefault() {} });

test('a short list gets no search field', () => {
  const { m, root } = menu(names(SEARCH_FROM));
  addProgramSearch(root, names(SEARCH_FROM), texts, true);
  assert.equal(m.querySelector('input'), null);
});

test('a long list is narrowed by typing, walked by the arrows and started with Enter; asked twice it has one field', () => {
  const all = names(100);
  const { m, root } = menu(all);
  addProgramSearch(root, all, texts, true);
  addProgramSearch(root, all, texts, true);
  assert.equal(m.children.filter((c) => c.tag === 'input').length, 1);
  const [input, none, ...rows] = m.children;
  assert.equal(input.focused, 1);
  input.value = 'app 4';
  input.listeners.input();
  assert.equal(rows.filter((r) => !r.hidden).length, 10);
  input.listeners.keydown(key('ArrowDown', input));
  assert.equal(rows[40].focused, 1);
  rows[40].listeners.keydown(key('ArrowDown', rows[40]));
  assert.equal(rows[41].focused, 1);
  rows[40].listeners.keydown(key('ArrowUp', rows[40]));
  assert.equal(input.focused, 2);
  input.listeners.keydown(key('Enter', input));
  assert.equal(rows[40].clicked, 1);
  input.value = 'nothing';
  input.listeners.input();
  assert.equal(none.hidden, false);
});
