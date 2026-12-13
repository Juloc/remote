/* =====================================================================
 * Photos for the machine, the two small decisions of JulOS 0.37 (app.js: S.autoPaste, sendImage, pasteImageFromClipboard), without a page: whether a picture that went to the clipboard of the machine is pasted there at once (the switch
 * "auto-paste", on by default, kept on this device like the other switches of a session) and which picture the clipboard of this device holds. Tests: tests/frontend/session/photo-paste.test.mjs.
 * ===================================================================== */

export const AUTOPASTE_STORE = 'rs.autopaste';
/** The machine needs a moment to take the picture before the key comes (0.37: 250 ms). */
export const PASTE_DELAY_MS = 250;

/** The switch as kept on this device: on unless the person turned it off. */
export function loadAutoPaste(storage = globalThis.localStorage) {
  try { return storage.getItem(AUTOPASTE_STORE) !== '0'; } catch { return true; }
}
export function saveAutoPaste(on, storage = globalThis.localStorage) {
  try { storage.setItem(AUTOPASTE_STORE, on ? '1' : '0'); } catch { /* this page only */ }
}

/** What follows a picture that the machine has in its clipboard: 'paste' (press Ctrl+V there) or 'keep' (the person pastes it). */
export const afterImage = (autoPaste) => (autoPaste ? 'paste' : 'keep');

/**
 * The first picture of the items of the device's clipboard (navigator.clipboard.read()): { type, blob } or null (nothing there that is a picture; a keyboard app that puts a copied picture in as text gives none either).
 * A picture that cannot be read is skipped.
 */
export async function imageFromClipboardItems(items) {
  for (const item of items || []) {
    const type = (item.types || []).find((x) => /^image\//.test(x));
    if (!type) continue;
    try { return { type, blob: await item.getType(type) }; } catch { /* the next item */ }
  }
  return null;
}

/** Whether this page can read the clipboard of the device for a picture at all (it needs a secure page and the browser's read); else the paste field of the sheet is the way. */
export const canReadImage = (win = globalThis.window, nav = globalThis.navigator) => !!(win && win.isSecureContext !== false && nav && nav.clipboard && nav.clipboard.read);
