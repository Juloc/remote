/* =====================================================================
 * A session in its own browser window, with "pin back" (JulOS 0.37, popout.js). Remote does it with what exists: the page lets go of the session but keeps it on the server (disconnect with keep, the way of
 * a reload), opens the same session page in a small window (?own=1), and that window takes the kept session back by itself (kept-take.js, no question). "Pin back" closes the window (its page lets go and keeps
 * the session the same way) and the first page takes it back again. When the server keeps nothing (keep time 0) the window starts a new session. Pure logic (tests/frontend/session/popout.test.mjs).
 * ===================================================================== */

/** The address of the window: the same session page with the mark. */
export const popUrl = (pathname) => `${String(pathname).split('?')[0]}?own=1`;

/** Was this page opened as the window of a session? */
export const isOwn = (search) => { try { return new URLSearchParams(search).get('own') === '1'; } catch { return false; } };

/** The window features: a popup about as large as the screen's work area allows, at most 1280 x 800. */
export function popFeatures(scr = { availWidth: 1280, availHeight: 800 }) {
  const w = Math.min(1280, Math.max(640, Math.round((scr.availWidth || 1280) * 0.8))), h = Math.min(800, Math.max(480, Math.round((scr.availHeight || 800) * 0.8)));
  return `popup=yes,width=${w},height=${h}`;
}

/**
 * Watches the window until it is closed (pin back, or the person closed it) and then calls onClosed once.
 * @param {{ win: { closed: boolean }, onClosed: () => void, every?: number, timers?: { set: Function, clear: Function } }} o
 * @returns {() => void} stop watching
 */
export function watchWindow({ win, onClosed, every = 700, timers = { set: (f, ms) => setInterval(f, ms), clear: (id) => clearInterval(id) } }) {
  const id = timers.set(() => { if (win.closed) { timers.clear(id); onClosed(); } }, every);
  return () => timers.clear(id);
}
