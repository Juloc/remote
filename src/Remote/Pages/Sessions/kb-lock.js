/* =====================================================================
 * Keyboard lock in full screen: the keys the browser and the system keep otherwise (Esc, Alt+Tab, the Windows key, Ctrl+W/T/N) go to the machine too. The browser can do it (navigator.keyboard.lock) only in Chrome
 * and Edge, on a secure page, while an element is in full screen, and only for the page at the top (docs/KEYS.md); elsewhere the person gets a hint, once. Holding Esc still ends full screen.
 * Who locks: this page when nothing frames it, the page of tabs around it (the same server), or the JulOS desk. The desk is another place, so it is told what is wanted and locks itself:
 *   to the desk    { t: 'base.desk.keys', all: true | false }     all keys are wanted (a session is open and has them), or not any more
 *   from the desk  { t: 'base.desk.keys', locked: true | false }  optional: whether it holds the lock now, for the hint
 * Posted to window.parent at the desk's origin only, and taken only from there. The base's helper sends it (baseDesk.keys, base decision 967) once the copy of the base has it; until then this page does, and says it again after its
 * load, for the desk forgets what a window wanted whose page loads. No DOM of its own (tests/frontend/session/kb-lock.test.mjs).
 * ===================================================================== */

export const KEYS_MESSAGE = 'base.desk.keys';

/** Can this browser lock the keyboard? */
export const canLock = (nav) => !!nav && !!nav.keyboard && typeof nav.keyboard.lock === 'function';

/**
 * @param {{ doc: Document, nav: Navigator, say: (text: string) => void, texts: { locked: string, unavailable: string }, desk?: { win: Window, origin: string } | null }} o
 *   nav: the navigator of the page at the top (this one, or the page of tabs around it); desk: this page is framed by the desk at that origin, which locks for it
 * @returns {{ want(on: boolean): Promise<void>, stop(): void }}  want: the session has the keys now, or gave them back (keys-grab.js)
 */
export function createKeyLock({ doc, nav, say, texts, desk = null }) {
  let told = false, wanted = false, asked = false;
  const once = (text) => { if (told) return; told = true; say(text); };
  const unlock = () => { if (canLock(nav) && typeof nav.keyboard.unlock === 'function') nav.keyboard.unlock(); };
  const helper = () => typeof desk.win.baseDesk?.keys === 'function';
  const tellDesk = () => { if (helper()) desk.win.baseDesk.keys(asked); else desk.win.parent.postMessage({ t: KEYS_MESSAGE, all: asked }, desk.origin); };
  const onLoad = () => { if (asked && !helper()) tellDesk(); };
  async function apply() {
    if (desk) {
      if (asked !== wanted) { asked = wanted; tellDesk(); }
      return;
    }
    if (!doc.fullscreenElement || !wanted) { unlock(); return; }
    if (!canLock(nav)) { once(texts.unavailable); return; }
    try { await nav.keyboard.lock(); } catch { once(texts.unavailable); return; }
    if (!doc.fullscreenElement || !wanted) unlock(); else once(texts.locked);
  }
  const onMessage = (e) => {
    if (e.source !== desk.win.parent || e.origin !== desk.origin || !e.data || e.data.t !== KEYS_MESSAGE || typeof e.data.locked !== 'boolean') return;
    if (e.data.locked) once(texts.locked);
  };
  doc.addEventListener('fullscreenchange', apply);
  if (desk) { desk.win.addEventListener('message', onMessage); desk.win.addEventListener('load', onLoad); }
  return {
    want(on) { wanted = !!on; return apply(); },
    stop() { doc.removeEventListener('fullscreenchange', apply); if (desk) { desk.win.removeEventListener('message', onMessage); desk.win.removeEventListener('load', onLoad); } },
  };
}
