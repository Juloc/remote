/* =====================================================================
 * A page of this app that is shown in a tab (docs/PLAN-TABS.md) and the page around it (SessionsPage.js). Both come from this server, so the page inside reads the object `rsTabs` of the page around it directly;
 * a frame of any other place throws and counts as none.
 *   rsTabs: { open(href, { another }), start(), close(win), step(dir), attach(win, { front(on), end() }), changed() }
 * ===================================================================== */

/** The page of tabs around this one, or null. */
export function tabHost(win = window) {
  try { return win.parent !== win && win.parent.location.origin === win.location.origin && win.parent.rsTabs ? win.parent.rsTabs : null; } catch { return null; }
}

/** The address of the page of tabs that opens this machine. */
export const tabsHref = (sessionHref) => '/sessions?open=' + (/^\/session\/([0-9a-f-]{36})/i.exec(sessionHref || '')?.[1] || '');

/** Ctrl+Alt+PageUp and PageDown go through the tabs, also while the keys belong to a machine. Returns whether the key was one of them. */
export function tabKey(e, host) {
  if (!host || !e.ctrlKey || !e.altKey || e.shiftKey || (e.key !== 'PageUp' && e.key !== 'PageDown')) return false;
  e.preventDefault(); e.stopImmediatePropagation();
  host.step(e.key === 'PageDown' ? 1 : -1);
  return true;
}
