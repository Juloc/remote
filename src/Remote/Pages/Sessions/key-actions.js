/* =====================================================================
 * The actions a key of the key editor can run, with names a person reads (docs/USER-TEST-2026-12-12.md fault 6). Pure logic, no DOM:
 * the editor shows a select of readable names, never the internal words. The texts are keys of Texts/de.txt and en.txt.
 * Tests: tests/frontend/session/key-actions.test.mjs.
 * ===================================================================== */

/** Internal action name -> text key, in the order the select lists them. */
export const ACTION_LABELS = {
  keyboard: 'rs.js.keyrows.a_keyboard', pastetext: 'rs.js.keyrows.a_pastetext', clip: 'rs.js.keyrows.a_clip', sendfile: 'rs.js.keyrows.a_sendfile', sendfolder: 'rs.js.keyrows.a_sendfolder', photo: 'rs.js.keyrows.a_photo', pasteimg: 'rs.js.keyrows.a_pasteimg',
  fullscreen: 'rs.js.keyrows.a_fullscreen', zoomin: 'rs.js.keyrows.a_zoomin', zoomout: 'rs.js.keyrows.a_zoomout', menu: 'rs.js.keyrows.a_menu', rows: 'rs.js.keyrows.a_rows',
};

/** The text key of an action's readable name, or null for a word that is no known action. */
export function actionLabelKey(name) {
  const n = typeof name === 'string' ? name.toLowerCase() : '';
  return Object.hasOwn(ACTION_LABELS, n) ? ACTION_LABELS[n] : null;
}

/** The choices of the select: the known actions the page really offers, in the fixed order, as { value, key }. */
export function actionChoices(available) {
  const have = new Set((Array.isArray(available) ? available : []).map((a) => String(a).toLowerCase()));
  return Object.keys(ACTION_LABELS).filter((n) => have.has(n)).map((n) => ({ value: n, key: ACTION_LABELS[n] }));
}
