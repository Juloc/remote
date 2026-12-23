// The side panel of a session (DECISIONS 38): its logic without a DOM, and the desk's tools of the computer bar with a small fake DOM (no browser): node --test tests/frontend
import test from 'node:test';
import assert from 'node:assert/strict';
import { createPanelState, panelPlace, PANEL_KEY } from '../../../src/Remote/Pages/Sessions/side-panel.js';

const store = (init = {}) => { const m = new Map(Object.entries(init)); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
function panels({ phone = false, storage = store(), ids = ['clip', 'files', 'vault'] } = {}) {
  const log = [], on = { phone };
  const s = createPanelState({ storage, phone: () => on.phone });
  for (const id of ids) { s.add(id); s.hooks(id, { onOpen: (o) => log.push(['open', id, !!o.restore]), onClose: () => log.push(['close', id]) }); }
  return { s, log, on, storage };
}

test('one panel at a time: opening another closes the first, the same one again closes it', () => {
  const { s, log } = panels();
  s.toggle('clip'); s.toggle('vault');
  assert.equal(s.current(), 'vault');
  assert.deepEqual(log, [['open', 'clip', false], ['close', 'clip'], ['open', 'vault', false]]);
  s.toggle('vault');
  assert.equal(s.current(), null);
  assert.equal(s.open('nothing'), false);
});

test('a panel that may not be left (a form with changes) stays: neither closed nor replaced', () => {
  const { s } = panels();
  let dirty = true;
  s.hooks('vault', { canClose: () => !dirty });
  s.open('vault');
  assert.equal(s.close(), false);
  assert.equal(s.open('clip'), false);
  assert.equal(s.current(), 'vault');
  dirty = false;
  assert.equal(s.open('clip'), true);
});

test('which panel was open is remembered on a computer and comes back', () => {
  const { s, storage } = panels();
  s.open('files');
  assert.equal(storage.getItem(PANEL_KEY), 'files');
  const next = panels({ storage });
  next.s.restore();
  assert.deepEqual(next.log, [['open', 'files', true]]);
  next.s.close();
  assert.equal(storage.getItem(PANEL_KEY), null);
});

test('a remembered panel this page does not have (no file list in a picture) stays remembered and nothing opens', () => {
  const storage = store({ [PANEL_KEY]: 'files' });
  const { s } = panels({ storage, ids: ['clip'] });
  s.restore();
  assert.equal(s.current(), null);
  assert.equal(storage.getItem(PANEL_KEY), 'files');
});

test('a phone never opens anything by itself and does not change what the computer remembers', () => {
  const storage = store({ [PANEL_KEY]: 'clip' });
  const { s } = panels({ phone: true, storage });
  s.restore();
  assert.equal(s.current(), null);
  s.open('vault'); s.close();
  assert.equal(storage.getItem(PANEL_KEY), 'clip');
});

test('wide is for the open panel and ends when it closes or changes', () => {
  const { s } = panels();
  s.setWide(true);
  assert.equal(s.wide(), false);
  s.open('files'); s.setWide(true);
  assert.equal(s.wide(), true);
  s.open('clip');
  assert.equal(s.wide(), false);
});

test('a menu under its word on a computer, a sheet on a phone', () => {
  assert.equal(panelPlace({ phone: false, width: 900 }), 'menu');
  assert.equal(panelPlace({ phone: false, width: 500 }), 'menu');
  assert.equal(panelPlace({ phone: true, width: 1400 }), 'sheet');
});

/* ---------- the desk's tools: a press of the desk's title bar is a press of the bar's button ---------- */
class Fake extends EventTarget {
  constructor(tag) { super(); this.tagName = String(tag).toUpperCase(); this.children = []; this.attrs = {}; this.style = { setProperty() {} }; this.dataset = {}; this.className = ''; this.hidden = false; this.textContent = ''; }
  get classList() {
    const list = () => this.className.split(/\s+/).filter(Boolean), set = (a) => { this.className = a.join(' '); };
    return { add: (...c) => set([...new Set([...list(), ...c])]), remove: (...c) => set(list().filter((x) => !c.includes(x))), replace: (a, b) => set(list().map((x) => (x === a ? b : x))), contains: (c) => list().includes(c), toggle: (c, on) => set(on ? [...new Set([...list(), c])] : list().filter((x) => x !== c)) };
  }
  append(...n) { for (const x of n) if (x && typeof x === 'object') { x.parentNode = this; this.children.push(x); } }
  prepend(...n) { this.append(...n); }
  replaceChildren(...n) { this.children = []; this.append(...n); }
  remove() { if (this.parentNode) this.parentNode.children = this.parentNode.children.filter((x) => x !== this); }
  contains(n) { return n === this || this.children.some((c) => c.contains?.(n)); }
  querySelector(sel) { const cls = sel.startsWith('.') ? sel.slice(1) : null; for (const c of this.children) { if (cls && c.classList?.contains(cls)) return c; const d = c.querySelector?.(sel); if (d) return d; } return null; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return this.attrs[k] ?? null; }
  closest() { return null; }
  focus() {}
  click() { this.dispatchEvent(new Event('click')); }
  getBoundingClientRect() { return { left: 0, top: 0, bottom: 0, right: 0 }; }
  get firstElementChild() { return this.children[0]; }
  get parentElement() { return this.parentNode; }
  replaceWith() {}
}

test('the desk may press the words of the bar; the clipboard and, in a terminal, the files open their panel', async () => {
  const doc = new Fake('document');
  Object.assign(doc, { createElement: (t) => new Fake(t), createElementNS: (_, t) => new Fake(t), createTextNode: (text) => ({ text }), getElementById: () => null, documentElement: new Fake('html'), body: new Fake('body'), activeElement: null, importNode: () => new Fake('svg') });
  doc.querySelector = () => null;
  globalThis.document = doc; globalThis.addEventListener ??= () => {}; globalThis.innerWidth = 1400;
  globalThis.localStorage = store();
  globalThis.DOMParser = class { parseFromString() { return { documentElement: new Fake('svg') }; } };
  const { createSidePanel } = await import('../../../src/Remote/Pages/Sessions/side-panel.js');
  const { buildComputerBars } = await import('../../../src/Remote/Pages/Sessions/pc-bar.js');
  const bars = new AbortController();
  const build = (kind, root) => {
    const main = new Fake('div'), top = new Fake('header'), bot = new Fake('footer');
    root.append(top, main, bot);
    Object.assign(root, { getBoundingClientRect: () => ({ top: 0, left: 0 }) });
    top.parentNode = root;
    const frame = { main, top, bot, msg: { node: new Fake('div') }, bandSignal: bars.signal, syncBand() {}, sheetList: [] };
    const panel = createSidePanel({ root, frame, phone: () => false, onLeave: () => {}, storage: store() });
    for (const id of ['clip', 'files']) panel.add(id, { title: id });
    const rows = { combos: () => [], sticky: { any: () => false, get: () => 'off' }, rows: [], o: {} };
    const ui = buildComputerBars(frame, { t: (k) => k, kind, machine: false, name: 'A', info: { sample: () => ({ ms: 4, fps: 0, kbps: 0, level: 'ok' }), load: () => ({ load: null, old: false }) }, rows, panel, sound: {}, taskbar: {}, transfer: () => [] });
    return { ui, panel };
  };
  const shell = build('ssh', new Fake('div'));
  for (const id of ['clip', 'files']) { assert.equal(shell.ui.openTool(id, 100), true, id); assert.equal(shell.panel.current(), id); }
  shell.ui.openTool('files', 100);
  assert.equal(shell.panel.current(), null);
  assert.equal(shell.ui.openTool('sound', 1), false, 'a terminal has no sound');
  bars.abort();
});

test('a panel may put its own buttons into the head; they show with that panel only', async () => {
  const doc = new Fake('document');
  Object.assign(doc, { createElement: (t) => new Fake(t), createElementNS: (_, t) => new Fake(t), createTextNode: (text) => ({ text }), getElementById: () => null, documentElement: new Fake('html'), body: new Fake('body'), activeElement: null });
  globalThis.document = doc; globalThis.addEventListener ??= () => {}; globalThis.innerWidth = 1400;
  const { createSidePanel } = await import('../../../src/Remote/Pages/Sessions/side-panel.js');
  const root = new Fake('div'), main = new Fake('div');
  root.append(main);
  const panel = createSidePanel({ root, frame: { main, bot: new Fake('footer'), sheetList: [] }, phone: () => false, onLeave: () => {}, storage: store() });
  const vault = panel.add('vault', { title: 'vault' });
  panel.add('clip', { title: 'clip' });
  const lock = new Fake('button');
  vault.setActions(lock);
  const box = lock.parentNode;
  vault.open();
  assert.equal(box.hidden, false);
  panel.open('clip');
  assert.equal(box.hidden, true);
  vault.setActions();
  assert.equal(box.children.length, 0);
});
