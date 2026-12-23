/* Remote in the JulOS desk (docs/DECISIONS.md 21, base dock.js): inside a desk window "Open" of a connection asks the desk for a window of its own, one per session; outside the desk it is a link as ever (PAGE-01).
 * The decision is a pure function (tested in node); wireDeskOpen is the thin part that reads the page. dock.js (loaded by the base when the app opted in and the hub frames the page) sets window.baseDesk; its open() answers
 * false when nothing was sent (not framed, no desk origin, a foreign address), and then the link is followed. */
import { tabHost } from '../c/FrameTabsHost.js';

/** Whether this page runs inside a desk window: the desk's helper is there, the page is framed, and the base named the desk's origin. */
export function inDeskWindow({ hasDesk, framed, deskOrigin }) {
  return !!hasDesk && !!framed && typeof deskOrigin === 'string' && deskOrigin !== '';
}

/** The address of the page of tabs (SessionsPage) that opens this machine. */
export const tabsHref = (sessionHref) => '/sessions?open=' + (/^\/session\/([0-9a-f-]{36})/i.exec(sessionHref || '')?.[1] || '');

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
    if (inDeskWindow(readDeskPage(win, doc))) { if (d.action === 'desk' && win.baseDesk.open(d.url, d.title)) e.preventDefault(); return; }
    // outside the desk the machines stand side by side in tabs (SessionsPage.js); a click with a key or into another window stays the browser's
    if (!plainClick || !isSessionHref(a.getAttribute('href') || '')) return;
    e.preventDefault();
    const host = tabHost(win);
    if (host) host.open(a.getAttribute('href')); else win.location.href = tabsHref(a.getAttribute('href'));
  });
}
