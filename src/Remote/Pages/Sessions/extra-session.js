/* =====================================================================
 * Another session to the same target (JulOS 0.37, "Weitere Sitzung zu diesem Ziel"). The connection menu opens the same session page in a new browser tab; every page load has its own session id, so the server
 * counts it as a second session and the per-person limit (the setting "sessions per person") decides: when it is reached, the new tab says why ("Too many sessions are open", the ticket's own answer).
 * The new tab carries ?extra=1 so that it starts a new session at once and does not offer a kept one (kept-take.js). Pure logic (tests/frontend/session/extra-session.test.mjs).
 * ===================================================================== */

/** The address of the second session: the same page with the mark. */
export const extraUrl = (pathname) => `${String(pathname).split('?')[0]}?extra=1`;

/** Was this page opened as a second session? */
export const isExtra = (search) => { try { return new URLSearchParams(search).get('extra') === '1'; } catch { return false; } };

/**
 * Opens the second session: in a window of the desk by asking the desk (its frame may open no tab; the number makes the address a new one, for a known address only brings its window to the front), else in a new
 * tab; 'opened' or 'blocked' (a browser that refused the window).
 */
export function openExtra({ win, pathname, name = '', inDesk = false, now = Date.now }) {
  if (inDesk && win.baseDesk?.open?.(`${extraUrl(pathname)}&n=${now().toString(36)}`, name)) return 'opened';
  const w = win.open(extraUrl(pathname), '_blank');      // not "noopener": that makes open() answer null, and a refused window could not be told apart
  if (!w) return 'blocked';
  try { w.opener = null; } catch { /* the tab is the same origin, nothing to hide */ }
  return 'opened';
}
