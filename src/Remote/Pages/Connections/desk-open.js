/* Remote in the JulOS desk (docs/DECISIONS.md 21, base dock.js): inside a desk window "Open" of a connection asks the desk for a window of its own, one per session; outside the desk it is a link as ever (PAGE-01).
 * The decision is a pure function (tested in node); wireDeskOpen is the thin part that reads the page. dock.js (loaded by the base when the app opted in and the hub frames the page) sets window.baseDesk; its open() answers
 * false when nothing was sent (not framed, no desk origin, a foreign address), and then the link is followed. */
import { tabHost } from '../c/FrameTabsHost.js';

/** Whether this page runs inside a desk window: the desk's helper is there, the page is framed, and the base named the desk's origin. */
export function inDeskWindow({ hasDesk, framed, deskOrigin }) {
  return !!hasDesk && !!framed && typeof deskOrigin === 'string' && deskOrigin !== '';
}

/**
 * The main key takes no colour of its own: the desk draws it in the person's accent, as every key of the bar.
 * What the start page puts into the title bar of its window, by what the desk says it can (base.desk.hello): null for a desk without a bar. A desk before the groups knows no sign for the plus and would drop the key with it.
 * <whole>: a desk that keeps the window's name beside the tools ('title', base decision 1047) has the name, the key and the window keys in one line, so the page's own row at the top goes; an older one keeps the row.
 */
export function startBar(can, words) {
  if (!Array.isArray(can) || !can.includes('bar')) return null;
  const tool = { id: 'add', ...(can.includes('groups') ? { icon: 'plus', go: true } : {}), text: words, label: words };
  return { tools: [tool], whole: can.includes('title') };
}

/** A link to a session page of this app: /session/<id> (and its terminal), no other. */
export function isSessionHref(href) {
  return /^\/session\/[0-9a-f-]{36}(\/terminal)?(\?[^#]*)?$/i.test(href);
}

/** What a click on a link does: ask the desk for a window (only in the desk, for a plain click on a session link) or navigate as the link says. */
export function openDecision({ inDesk, href, title, plainClick = true }) {
  if (!inDesk || !plainClick || !isSessionHref(href)) return { action: 'navigate' };
  return { action: 'desk', url: href, title: (title || '').trim() };
}

export function readDeskPage(win = window, doc = document) {
  const meta = doc.querySelector('meta[name="base-desk"]');
  return { hasDesk: typeof win.baseDesk?.open === 'function', framed: win.parent !== win && !tabHost(win), deskOrigin: meta ? meta.content : '' };
}

/** Whether this window was opened on <href>'s session: the desk keeps a window by the address it was opened with, so asking it for that address would only bring this very window to the front (a dead tile after "Back"). */
export function opensHere(href, win = window) {
  const entry = win.navigation?.entries?.()[0];
  // base sends no referrer, so the browser hides the address of an earlier document: each entry keeps its own in its state (base Return.js)
  const first = entry?.url || entry?.getState?.()?.baseBack?.u;
  if (!first) return false;
  const u = new URL(first, win.location.href), at = new URL(href, u);
  return u.pathname.replace(/\/terminal$/i, '') === at.pathname.replace(/\/terminal$/i, '') && u.search === at.search;
}

/** Names this window in the desk (the title bar and the taskbar); dock.js may load after this module, so it waits for the load. */
export function deskTitle(text, win = window) {
  const send = () => { if (typeof win.baseDesk?.title === 'function') win.baseDesk.title(text); };
  if (typeof win.baseDesk?.title === 'function') send(); else win.addEventListener('load', send, { once: true });
}

/** Sends a click on a session link to the desk. <titleOf> gives the window's title for a link. */
export function wireDeskOpen(titleOf, win = window, doc = document) {
  doc.addEventListener('click', (e) => {
    const a = e.target instanceof Element ? e.target.closest('a[href]') : null;
    if (!a) return;
    const plainClick = e.button === 0 && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey && !a.target;
    const d = openDecision({ inDesk: inDeskWindow(readDeskPage(win, doc)), href: a.getAttribute('href') || '', title: titleOf(a), plainClick });
    if (inDeskWindow(readDeskPage(win, doc))) { if (d.action === 'desk' && !opensHere(d.url, win) && win.baseDesk.open(d.url, d.title)) e.preventDefault(); return; }
    // outside the desk a machine is opened in the window as any link is (one machine per window); inside a page of tabs, that page takes it
    const host = tabHost(win);
    if (host && plainClick && isSessionHref(a.getAttribute('href') || '')) { e.preventDefault(); host.open(a.getAttribute('href')); }
  });
}
