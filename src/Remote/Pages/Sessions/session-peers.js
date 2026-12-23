/* =====================================================================
 * The open sessions of this browser, for the list under the session pill (the owner's reference of 18 Dec: "Sitzungen", the one in front ticked). Every session page of this app
 * says who it is on a BroadcastChannel of this origin; nothing leaves the browser and nothing comes from the machine. A page that goes says goodbye; one that is asked answers.
 * The entries are plain data: { key, name, href } with the name cut, the address a path of this app's own session pages (desk-open.js isSessionHref), else the entry is dropped.
 * Pure part (peerEntry) tested in tests/frontend/session/session-peers.test.mjs.
 * ===================================================================== */
import { isSessionHref } from './desk-open.js';
import { tabHost } from '../c/FrameTabsHost.js';

const KEY_RE = /^[A-Za-z0-9-]{8,64}$/;

/** A message of another page as an entry, or null (anything that is not exactly the shape is dropped). */
export function peerEntry(m) {
  if (!m || typeof m !== 'object' || (m.t !== 'hi' && m.t !== 'here')) return null;
  if (typeof m.key !== 'string' || !KEY_RE.test(m.key) || typeof m.name !== 'string' || typeof m.href !== 'string' || !isSessionHref(m.href)) return null;
  return { key: m.key, name: Array.from(m.name.trim()).slice(0, 80).join(''), href: m.href };
}

/**
 * @param self  { name, href } of this page (href: path and query of this session page)
 * @returns {{ key, list(): [{ key, name, href, self }], ask(): Promise<void>, close(): void }}
 */
export function createPeers(self, Channel = globalThis.BroadcastChannel) {
  const key = (globalThis.crypto && crypto.randomUUID) ? crypto.randomUUID() : String(Date.now()) + '-' + Math.random().toString(36).slice(2, 10);
  const peers = new Map();
  const me = () => ({ key, name: self.name, href: self.href });
  if (typeof Channel !== 'function') return { key, list: () => [{ ...me(), self: true }], ask: async () => {}, put() {}, onPut() {}, close() {} };
  let take = null;
  const ch = new Channel('rs.sessions');
  const say = (t) => { try { ch.postMessage({ t, ...me() }); } catch { /* closed */ } };
  ch.onmessage = (e) => {
    const m = e.data;
    if (m && m.t === 'bye' && typeof m.key === 'string') { peers.delete(m.key); return; }
    if (m && m.t === 'who') { say('here'); return; }
    if (m && m.t === 'put') { if (m.to === key && typeof m.person === 'string' && typeof m.text === 'string' && m.text.length <= 65536) take?.({ person: m.person, text: m.text }); return; }
    const p = peerEntry(m);
    if (!p || p.key === key) return;
    peers.set(p.key, p);
    if (m.t === 'hi') say('here');
  };
  say('hi');
  const bye = () => { try { ch.postMessage({ t: 'bye', key }); } catch { /* closed */ } };
  addEventListener('pagehide', bye);
  return {
    key,
    list: () => [{ ...me(), self: true }, ...[...peers.values()].map((p) => ({ ...p, self: false }))],
    /** Asks the others again (a page may have gone without a word): the list is fresh after a short moment. */
    ask() { peers.clear(); try { ch.postMessage({ t: 'who' }); } catch { /* closed */ } return new Promise((r) => setTimeout(r, 150)); },
    /** A text for one other page (the menu of the terminal, term-actions.js): only the page named takes it. */
    put(to, { person, text }) { try { ch.postMessage({ t: 'put', to, person, text }); } catch { /* closed */ } },
    onPut(fn) { take = fn; },
    close() { bye(); removeEventListener('pagehide', bye); ch.close(); },
  };
}

/**
 * The list under the session pill, for both session pages (a picture and a terminal). A tap on another session brings its window in the desk (the desk fronts the window that shows the address);
 * outside the desk this page goes there: a browser does not let a page front another tab, and the session page there takes the session over (kept-take.js asks when it is open elsewhere).
 */
export function sessionList({ name, inDesk }, win = window, peers = createPeers({ name, href: win.location.pathname + win.location.search })) {
  return {
    list: () => peers.list(), ask: () => peers.ask(),
    put: (to, message) => peers.put(to, message), onPut: (fn) => peers.onPut(fn),
    open(s) { const host = tabHost(win); if (host) host.open(s.href); else if (!(inDesk && win.baseDesk.open(s.href, s.name))) win.location.href = s.href; },          // on a phone the desk opens no second window and answers false
  };
}

/** The other open sessions as places a text can be given to (the menu "Clipboard"): { name, give(text) }. person: the signed-in one, checked by the page that takes it. */
export const otherSessions = (sessions, person = document.querySelector('[data-person]')?.dataset.person || '') => sessions.list().filter((s) => !s.self).map((s) => ({ name: s.name, give: (text) => sessions.put(s.key, { person, text }) }));
