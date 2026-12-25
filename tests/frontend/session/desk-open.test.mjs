import test from 'node:test';
import assert from 'node:assert/strict';
import { inDeskWindow, isSessionHref, openDecision, wireDeskOpen, deskTitle, startBar, ADD_COLOUR, opensHere, noWayBack } from '../../../src/Remote/Pages/Connections/desk-open.js';

const ID = '123e4567-e89b-42d3-a456-426614174000';

test('a page is in the desk only when dock.js is there, the page is framed and the desk origin is named', () => {
  assert.equal(inDeskWindow({ hasDesk: true, framed: true, deskOrigin: 'https://desk.example.com' }), true);
  assert.equal(inDeskWindow({ hasDesk: false, framed: true, deskOrigin: 'https://desk.example.com' }), false);
  assert.equal(inDeskWindow({ hasDesk: true, framed: false, deskOrigin: 'https://desk.example.com' }), false);
  assert.equal(inDeskWindow({ hasDesk: true, framed: true, deskOrigin: '' }), false);
});

test('only the session pages of the app are asked of the desk', () => {
  assert.equal(isSessionHref(`/session/${ID}`), true);
  assert.equal(isSessionHref(`/session/${ID}/terminal`), true);
  assert.equal(isSessionHref(`/connections/${ID}`), false);
  assert.equal(isSessionHref(`https://evil.example.com/session/${ID}`), false);
  assert.equal(isSessionHref(`//evil.example.com/session/${ID}`), false);
});

test('in the desk Open asks for a window, outside it navigates', () => {
  assert.deepEqual(openDecision({ inDesk: true, href: `/session/${ID}`, title: ' Office PC ' }), { action: 'desk', url: `/session/${ID}`, title: 'Office PC' });
  assert.deepEqual(openDecision({ inDesk: false, href: `/session/${ID}`, title: 'Office PC' }), { action: 'navigate' });
  assert.deepEqual(openDecision({ inDesk: true, href: `/connections/${ID}`, title: 'x' }), { action: 'navigate' });
  assert.deepEqual(openDecision({ inDesk: true, href: `/session/${ID}`, title: 'x', plainClick: false }), { action: 'navigate' });    // a new tab or a download keeps its way
});

test('a click in the desk sends the window request and is stopped; when the desk takes nothing the link is followed', () => {
  const listeners = [];
  const doc = { addEventListener: (t, f) => listeners.push(f), querySelector: () => ({ content: 'https://desk.example.com' }) };
  const calls = [];
  const win = { parent: {}, baseDesk: { open: (u, t) => { calls.push([u, t]); return win.accept; }, title() {} } };
  class El { closest() { return a; } }
  globalThis.Element = El;
  const a = Object.assign(new El(), { target: '', getAttribute: () => `/session/${ID}` });
  wireDeskOpen(() => 'Office PC', win, doc);
  let stopped = 0;
  const click = () => listeners[0]({ target: new El(), button: 0, preventDefault: () => { stopped++; } });
  win.accept = true; click();
  assert.deepEqual(calls, [[`/session/${ID}`, 'Office PC']]);
  assert.equal(stopped, 1);
  win.accept = false; click();
  assert.equal(stopped, 1);
  win.baseDesk = undefined; win.location = { href: '', origin: 'https://remote.example.com' }; click();            // outside the desk: no call
  assert.equal(calls.length, 2);
  assert.equal(stopped, 1); assert.equal(win.location.href, '');          // one machine per window: the link is the browser's
  const opened = [];
  win.location.href = ''; win.parent = { location: { origin: win.location.origin }, baseTabs: { open: (h) => opened.push(h) } }; click();            // in a tab: the page around opens it
  assert.deepEqual(opened, [`/session/${ID}`]); assert.equal(win.location.href, '');
  a.getAttribute = () => '/connections/new'; const before = stopped; click();
  assert.equal(stopped, before);            // every other link is the browser's
  delete globalThis.Element;
});

test('the window title is sent at once, or when the page has loaded and dock.js with it', () => {
  const sent = [];
  deskTitle('Office PC', { baseDesk: { title: (s) => sent.push(s) } });
  assert.deepEqual(sent, ['Office PC']);
  let later;
  const win = { addEventListener: (_, f) => { later = f; } };
  deskTitle('Box', win);
  win.baseDesk = { title: (s) => sent.push(s) };
  later();
  assert.deepEqual(sent, ['Office PC', 'Box']);
  assert.doesNotThrow(() => deskTitle('x', { addEventListener: () => {} }));
});


test('the start page in a window: one key in the app colour; the page row goes only where the desk keeps the window name beside it', () => {
  assert.equal(startBar(['session'], 'Add'), null);
  assert.deepEqual(startBar(['bar'], 'Add'), { tools: [{ id: 'add', text: 'Add', label: 'Add' }], whole: false });
  assert.deepEqual(startBar(['bar', 'groups'], 'Add'), { tools: [{ id: 'add', icon: 'plus', go: true, colour: ADD_COLOUR, text: 'Add', label: 'Add' }], whole: false });
  assert.equal(startBar(['bar', 'groups', 'title', 'tray', 'meter', 'give', 'sizing'], 'Add').whole, true);
});

test('a window opened on a machine follows that machine\'s link itself: asking the desk would only raise this very window', () => {
  const win = (url) => ({ location: { href: 'https://app.example.com/connections' }, navigation: { entries: () => [{ url }, { url: 'https://app.example.com/connections' }] } });
  assert.equal(opensHere(`/session/${ID}`, win(`https://app.example.com/session/${ID}/terminal`)), true);
  assert.equal(opensHere(`/session/${ID}`, win(`https://app.example.com/session/${ID}`)), true);
  assert.equal(opensHere(`/session/${ID}`, win('https://app.example.com/connections')), false);
  assert.equal(opensHere(`/session/${ID}`, win(`https://app.example.com/session/${ID}?extra=1`)), false);
  assert.equal(opensHere(`/session/${ID}`, {}), false);
  // the browser hides an earlier address (no referrer): the entry's own state says it
  const hidden = { location: { href: 'https://app.example.com/connections' }, navigation: { entries: () => [{ url: null, getState: () => ({ baseBack: { u: `/session/${ID}/terminal` } }) }] } };
  assert.equal(opensHere(`/session/${ID}`, hidden), true);
});

test('a terminal in a window of the desk has no way back: the arrow would close its shell', () => {
  const run = (framed) => {
    const on = {}, said = [], removed = [];
    const win = { baseDesk: { open() {}, back: (can) => said.push(can) }, addEventListener: (t, fn) => { on[t] = fn; }, navigation: { addEventListener: (t, fn) => { on[t] = fn; } } };
    win.parent = framed ? {} : win;
    const doc = { readyState: 'loading', querySelector: () => ({ content: 'https://desk.example.com' }), querySelectorAll: () => [{ removeAttribute: (n) => removed.push(n) }] };
    noWayBack(win, doc);
    on.load?.(); on.currententrychange?.();
    return { said, removed };
  };
  assert.deepEqual(run(true), { said: [false, false], removed: ['data-back'] });
  assert.deepEqual(run(false), { said: [], removed: [] });
});
