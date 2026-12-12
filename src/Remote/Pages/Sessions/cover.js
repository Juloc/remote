/* =====================================================================
 * While a session covers the page (docs/USER-TEST-2026-12-12.md fault 17), the page behind it - the base's top bar, the bottom navigation, everything that is not the session - gets
 * the attribute `inert`: nothing of it takes the focus or a tap, and a screen reader does not read it. Leaving the page, or a page that comes back from the browser's cache, puts it right.
 * Works on the elements along the way from the session element up to the body: every sibling of one of them is the page behind. No DOM globals are needed (tests: tests/frontend/session/cover.test.mjs).
 * ===================================================================== */

const SKIP = new Set(['SCRIPT', 'STYLE', 'LINK', 'TEMPLATE', 'NOSCRIPT']);

/** The elements behind the session: the siblings of the session element and of each of its ancestors (up to the root element's child list). */
export function pageBehind(root) {
  const out = [];
  for (let node = root; node && node.parentElement; node = node.parentElement) {
    for (const sib of node.parentElement.children) if (sib !== node && !SKIP.has(sib.tagName)) out.push(sib);
  }
  return out;
}

/**
 * Makes the page behind the session inert. Returns { release(), cover() }: release gives back only what this call changed (an element that was inert before stays so),
 * cover() does it again (after a return from the cache). The first cover happens at once.
 */
export function coverPage(root) {
  let changed = [];
  const cover = () => { release(); changed = pageBehind(root).filter((e) => !e.inert); for (const e of changed) e.inert = true; };
  const release = () => { for (const e of changed) e.inert = false; changed = []; };
  cover();
  return { cover, release };
}
