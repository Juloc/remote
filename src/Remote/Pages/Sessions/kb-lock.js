/* =====================================================================
 * Keyboard lock in full screen (JulOS 0.37, LOCKED_KEYS): in full screen the system keys (Esc, Alt, the Windows key, Ctrl+W/T/N, F4, F5) go to the machine and not to the browser. The browser can do it
 * (navigator.keyboard.lock) only in Chrome and Edge, only in full screen and only on a secure page; elsewhere the person gets a hint, once. Holding Esc still ends full screen. No DOM of its own:
 * the page gives the document, the navigator and a way to say a line (tests/frontend/session/kb-lock.test.mjs).
 * ===================================================================== */

/** The keys (KeyboardEvent.code) that go to the machine while the page is in full screen. */
export const LOCKED_KEYS = ['Escape', 'Tab', 'AltLeft', 'AltRight', 'MetaLeft', 'MetaRight', 'ControlLeft', 'ControlRight', 'KeyW', 'KeyT', 'KeyN', 'F4', 'F5'];

/** Can this browser lock the keyboard? */
export const canLock = (nav) => !!nav && !!nav.keyboard && typeof nav.keyboard.lock === 'function';

/**
 * Watches full screen of the document. On entering it locks the keys and says, once per page, what now goes to the machine; where the browser cannot, it says so once. On leaving it unlocks.
 * @param {{ doc: Document, nav: Navigator, say: (text: string) => void, texts: { locked: string, unavailable: string } }} o
 * @returns {{ stop(): void }}
 */
export function watchKeyLock({ doc, nav, say, texts }) {
  let told = false;
  const once = (text) => { if (told) return; told = true; say(text); };
  const onChange = async () => {
    if (doc.fullscreenElement) {
      if (!canLock(nav)) { once(texts.unavailable); return; }
      try { await nav.keyboard.lock(LOCKED_KEYS); once(texts.locked); } catch { once(texts.unavailable); }
    } else if (canLock(nav) && typeof nav.keyboard.unlock === 'function') nav.keyboard.unlock();
  };
  doc.addEventListener('fullscreenchange', onChange);
  return { stop: () => doc.removeEventListener('fullscreenchange', onChange) };
}
