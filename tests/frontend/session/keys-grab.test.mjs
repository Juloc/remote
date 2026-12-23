// All keys go to the machine, and the ways out (docs/KEYS.md): the rules, and the grab on a fake window.
import test from 'node:test';
import assert from 'node:assert/strict';
import { WayOut, browserKey, createKeyGrab, inTab, loadOuts, saveOuts, outRows } from '../../../src/Remote/Pages/Sessions/keys-grab.js';

const MOD = { ControlLeft: 'Control', ControlRight: 'Control', ShiftLeft: 'Shift', AltLeft: 'Alt', AltRight: 'Alt', MetaLeft: 'Meta' };
/** Events with the modifier flags a browser gives, from a list like '+ControlLeft +AltLeft -AltLeft'. */
function events(list, o = {}) {
  const held = new Set();
  return list.split(' ').map((x) => {
    const code = x.slice(1), down = x[0] === '+';
    if (down) held.add(code); else held.delete(code);
    const has = (s) => [...held].some((c) => c.startsWith(s));
    return { type: down ? 'keydown' : 'keyup', code, key: o.key?.[code] || MOD[code] || (code.startsWith('Key') ? code[3].toLowerCase() : code), ctrlKey: has('Control'), shiftKey: has('Shift'), altKey: has('Alt'), metaKey: has('Meta'), getModifierState: () => !!o.altGr };
  });
}
const outOf = (list, outs, o) => { const w = new WayOut(outs); return events(list, o).filter((e) => (e.type === 'keydown' ? (w.down(e), false) : w.up(e))).length; };

test('Ctrl+Alt+Shift alone is a way out, in any order, once', () => {
  assert.equal(outOf('+ControlLeft +AltLeft +ShiftLeft -ShiftLeft -AltLeft -ControlLeft'), 1);
  assert.equal(outOf('+ShiftLeft +AltLeft +ControlRight -ControlRight -ShiftLeft -AltLeft'), 1);
});
test('with another key it stays a combination for the machine', () => {
  assert.equal(outOf('+ControlLeft +AltLeft +ShiftLeft +KeyS -KeyS -ShiftLeft -AltLeft -ControlLeft'), 0);
  assert.equal(outOf('+ControlLeft +AltLeft +ShiftLeft +MetaLeft -MetaLeft -ShiftLeft -AltLeft -ControlLeft'), 0);
  const w = new WayOut(), e = events('+ControlLeft +AltLeft +ShiftLeft -ShiftLeft');
  e.slice(0, 3).forEach((x) => w.down(x)); w.spoil();          // a click between
  assert.equal(w.up(e[3]), '');
});
test('AltGr with Shift is no way out (Windows holds Ctrl for AltGr)', () => {
  assert.equal(outOf('+ControlLeft +AltRight +ShiftLeft -ShiftLeft -AltRight -ControlLeft', undefined, { altGr: true, key: { AltRight: 'AltGraph' } }), 0);
});
test('right Ctrl alone is one only when chosen, and never as part of a shortcut', () => {
  const both = { combo: true, right: true };
  assert.equal(outOf('+ControlRight -ControlRight'), 0);
  assert.equal(outOf('+ControlRight -ControlRight', both), 1);
  assert.equal(outOf('+ControlLeft -ControlLeft', both), 0);
  assert.equal(outOf('+ControlRight +KeyC -KeyC -ControlRight', both), 0);
  assert.equal(outOf('+ControlRight +ShiftLeft -ShiftLeft -ControlRight', both), 0);
  assert.equal(outOf('+ControlLeft +AltLeft +ShiftLeft -ShiftLeft -AltLeft -ControlLeft', { combo: false, right: false }), 0);
});
test('a release that never came does not make the next key a way out', () => {
  const w = new WayOut({ combo: true, right: true });
  w.down(events('+AltLeft')[0]); w.down(events('+KeyA')[0]); w.up(events('+KeyA -KeyA')[1]);
  const [d, u] = events('+ControlRight -ControlRight'); w.down(d);
  assert.equal(w.up(u), 'right');
});
test('the choice is kept on the device; combo on and right Ctrl off at first', () => {
  const m = new Map(), s = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) };
  assert.deepEqual(loadOuts(s), { combo: true, right: false });
  saveOuts(s, { combo: true, right: true });
  assert.deepEqual(loadOuts(s), { combo: true, right: true });
  assert.deepEqual(loadOuts({ getItem() { throw new Error('no storage'); } }), { combo: true, right: false });
});

const k = (key, o = {}) => ({ key, code: o.code || 'Key' + key.toUpperCase(), getModifierState: () => !!o.altGr, ...o });
test('a terminal: shortcuts of the browser are stopped, characters, AltGr, dead keys, copy and paste are not', () => {
  for (const e of [k('F5'), k('F12'), k('BrowserBack'), k('r', { ctrlKey: true }), k('W', { ctrlKey: true, shiftKey: true }), k('Tab', { ctrlKey: true }), k('1', { ctrlKey: true }), k('ArrowLeft', { altKey: true })]) assert.equal(browserKey(e), true, e.key);
  for (const e of [k('a'), k('Dead'), k('Enter'), k('Escape'), k('c', { ctrlKey: true }), k('v', { ctrlKey: true }), k('C', { ctrlKey: true, shiftKey: true }), k('V', { ctrlKey: true, shiftKey: true }), k('Insert', { ctrlKey: true }), k('Insert', { shiftKey: true }),
    k('@', { ctrlKey: true, altKey: true, altGr: true }), k('@', { ctrlKey: true, altKey: true }), k('b', { altKey: true }), k('v', { metaKey: true }), k('Control', { ctrlKey: true, code: 'ControlLeft' }), k('a', { ctrlKey: true, isComposing: true })]) assert.equal(browserKey(e), false, e.key);
});

/** A window with a picture; press(list) sends keys, fire(type, event) anything else. */
function world(over = {}) {
  const on = {}, log = [], body = {}, picture = { contains: (x) => x === picture || x === inner }, inner = {}, m = over.kept || new Map();
  const state = { live: true, computer: true, tab: true };
  const history = { state: null, pushState(s) { this.state = s; log.push('push'); }, forward: () => log.push('forward'), back: () => log.push('back') };
  const win = { document: { body, documentElement: {}, hasFocus: () => state.focused !== false }, focus: () => log.push('window'), history, navigator: {}, addEventListener: (t, f) => (on[t] ||= []).push(f) };
  win.document.activeElement = inner;
  const grab = createKeyGrab({
    win, picture, mine: (x) => x === picture || x === inner, live: () => state.live, computer: () => state.computer, tab: () => state.tab, storage: { getItem: (x) => m.get(x) ?? null, setItem: (x, v) => m.set(x, v) },
    down: (e) => { log.push('+' + e.code); e.preventDefault(); }, up: (e) => log.push('-' + e.code), focus: () => log.push('focus'), blur: () => log.push('blur'), release: () => log.push('release'),
    changed: (x) => log.push('has:' + x), say: (x) => log.push('say:' + x), texts: { first: 'first', left: 'left', edge: 'edge', back: 'back' }, ...over,
  });
  const fire = (type, e = {}) => { const ev = { type, target: inner, stopped: false, preventDefault() { this.stopped = true; }, ...e }; for (const f of on[type] || []) f(ev); return ev; };
  return { grab, log, state, win, history, body, picture, fire, press: (list, target) => events(list).map((e) => fire(e.type, { ...e, target: target || inner, stopped: false })) };
}
test('keys go to the machine and are stopped in the browser, also when nothing has the focus', () => {
  const w = world(); w.log.length = 0;
  assert.equal(w.press('+F5 -F5')[0].stopped, true);
  assert.equal(w.press('+KeyA', w.body)[0].stopped, true);
  assert.ok(w.log.includes('+F5') && w.log.includes('+KeyA') && w.log.includes('focus'));
  assert.equal(w.press('+KeyB', {})[0].stopped, false, 'a field of the page keeps its keys');
});
test('the first line comes once, on a computer only', () => {
  const w = world(); w.press('+KeyA -KeyA +KeyB');
  assert.equal(w.log.filter((x) => x === 'say:first').length, 1);
  const p = world(); p.state.computer = false; p.press('+KeyA'); p.fire('pointerdown');
  assert.ok(!p.log.includes('say:first') && !p.log.includes('push'));
});
test('after a way out everything is let go and the keys are the browser\'s until a press into the picture', () => {
  const w = world(); w.grab.refresh();
  w.press('+ControlLeft +AltLeft +ShiftLeft -ShiftLeft');
  assert.ok(w.log.includes('release') && w.log.includes('blur') && w.log.at(-2) === 'has:false');
  w.log.length = 0;
  assert.equal(w.press('+F5')[0].stopped, false);
  assert.deepEqual(w.log, []);
  w.fire('pointerdown', { target: {} }); assert.equal(w.grab.away, true, 'the bar is not the picture');
  w.fire('pointerdown'); assert.equal(w.grab.away, false); assert.ok(w.log.includes('has:true'));
  assert.equal(w.press('+F5')[0].stopped, true);
});
test('another window in front lets every key go', () => {
  const w = world(); w.press('+AltLeft'); w.log.length = 0; w.fire('blur');
  assert.deepEqual(w.log, ['release']);
});
test('a press in a frame that has not the focus brings it there, also on a menu that keeps the focus where it is', () => {
  const w = world(); w.fire('pointerdown', { target: {} }); assert.ok(!w.log.includes('window'));
  w.state.focused = false; w.fire('pointerdown', { target: {} }); assert.ok(w.log.includes('window'));
});
test('no session, no keys: the browser has them', () => {
  const w = world(); w.state.live = false;
  assert.equal(w.press('+F5')[0].stopped, false);
  assert.equal(w.fire('mouseup', { button: 3 }).stopped, false);
});
test('Escape closes an open menu and does not go to the machine', () => {
  const w = world({ closes: () => true });
  w.press('+Escape'); assert.ok(!w.log.includes('+Escape'));
});
test('back and forward of the mouse never reach the history, wherever the mouse is; other buttons are left alone', () => {
  const w = world();
  for (const type of ['mousedown', 'mouseup', 'auxclick']) for (const button of [3, 4]) assert.equal(w.fire(type, { button, target: {} }).stopped, true, type + button);
  assert.equal(w.fire('pointerdown', { button: 3 }).stopped, false, 'a stopped pointerdown swallows the mouseup that has to be stopped');
  assert.equal(w.fire('mouseup', { button: 0 }).stopped, false);
});
test('a step back is taken back while the session is open, and goes on when it ended', () => {
  const w = world(); w.fire('pointerdown'); w.press('+KeyA');
  assert.equal(w.log.filter((x) => x === 'push').length, 1);
  w.history.state = null; w.fire('popstate');
  assert.ok(w.log.includes('forward') && w.log.includes('say:back') && !w.log.includes('back'));
  w.state.live = false; w.fire('popstate');
  assert.equal(w.log.at(-1), 'back');
});
test('a page closed by a key that cannot be stopped asks first; the cross of the tab does not', () => {
  const w = world(), asks = () => w.fire('beforeunload').stopped;
  assert.equal(asks(), false);
  w.press('+ControlLeft'); assert.equal(asks(), true, 'Ctrl+W of a tab');
  w.state.tab = false; assert.equal(asks(), false, 'an app window or full screen hands Ctrl+W out: it was stopped, something else closes the page');
  w.fire('blur'); w.press('+AltLeft'); assert.equal(asks(), true, 'Alt+F4 closes an app window too');
  w.state.tab = true; w.fire('blur'); w.press('+ShiftLeft'); assert.equal(asks(), false);
});
test('a tab is a page with the display mode of a browser that is not in full screen', () => {
  const win = (mode, full) => ({ document: { fullscreenElement: full ? {} : null }, matchMedia: (q) => ({ matches: q === `(display-mode: ${mode})` }) });
  assert.deepEqual([win('browser'), win('browser', true), win('standalone')].map(inTab), [true, false, false]);
});
test('the line after a way out comes once per way and device', () => {
  const kept = new Map(), w = world({ kept }), said = (x, t = 'left') => x.log.filter((y) => y === 'say:' + t).length;
  const combo = '+ControlLeft +AltLeft +ShiftLeft -ShiftLeft -AltLeft -ControlLeft';
  w.press(combo); w.fire('pointerdown'); w.press(combo);
  assert.equal(said(w), 1);
  w.fire('pointerdown'); w.grab.setOut('right', true); w.press('+ControlRight -ControlRight');
  assert.equal(said(w), 2, 'the other way has its own first time');
  const later = world({ kept }); later.press(combo); later.fire('pointerdown'); later.press('+ControlRight -ControlRight');
  later.fire('pointerdown'); later.grab.bar(true); later.grab.bar(false); later.grab.bar(true);
  assert.deepEqual([said(later), said(later, 'edge'), said(later, 'first')], [0, 1, 0]);
});
test('the mouse on the bar has the keys only for as long as it is there', () => {
  const w = world(); w.grab.refresh(); w.press('+ShiftLeft'); w.log.length = 0; w.win.document.activeElement = w.body;
  w.grab.bar(true);
  assert.ok(w.log.includes('release') && w.log.includes('blur') && w.log.includes('has:false'));
  assert.equal(w.press('+F5')[0].stopped, false); assert.equal(w.grab.away, true);
  w.log.length = 0; w.grab.bar(false);
  assert.deepEqual(w.log, ['has:true', 'focus'], 'back over the picture without a press');
  assert.equal(w.press('+F5')[0].stopped, true);
});
test('a field the person went into from the bar keeps its focus; after a way out by key the bar changes nothing', () => {
  const w = world(); w.grab.bar(true); w.win.document.activeElement = {}; w.log.length = 0; w.grab.bar(false);
  assert.ok(!w.log.includes('focus'));
  w.press('+ControlLeft +AltLeft +ShiftLeft -ShiftLeft'); w.log.length = 0; w.win.document.activeElement = w.body;
  w.grab.bar(true); w.grab.bar(false);
  assert.deepEqual(w.log, []); assert.equal(w.grab.away, true);
});
test('the two switches of the menu', () => {
  const w = world(), rows = outRows(w.grab, (x) => x);
  assert.deepEqual(rows.map((r) => r.on()), [true, false]);
  rows[1].toggle(); assert.deepEqual(w.grab.outs(), { combo: true, right: true });
});
