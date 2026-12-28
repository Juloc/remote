/* =====================================================================
 * The phone's keyboard switches of JulOS 0.37 (app.js applyKbMode, autoKb), without a DOM (tests/frontend/session/kb-mode.test.mjs).
 *   Keyboard mode: 'rich' = a field that takes images from the keyboard (stickers, GIFs) and shows suggestions; 'normal' = a text field with suggestions; 'direct' = a password field, so the keyboard offers no suggestions
 *   and no autocorrect (every change is still sent as backspaces plus the new text, kb-input.js). Kept on this device.
 *   Auto keyboard: a tap on a text field of the machine (the pointer turns into the text pointer) opens the keyboard; the switch turns that off. Kept on this device.
 * ===================================================================== */

export const INPUT_MODES = ['rich', 'normal', 'direct'];
export const INPUT_MODE_TEXT = { rich: 'rs.js.kbm_rich', normal: 'rs.js.kbm_normal', direct: 'rs.js.kbm_direct' };
const MODE_KEY = 'rs.kbinput', AUTO_KEY = 'rs.autokb';

/** A kept value is a mode, or it is the default of JulOS 0.37: the field that takes images too. */
export const normalizeInputMode = (v) => (INPUT_MODES.includes(v) ? v : 'rich');
/** Which field takes the keys: the one that holds images, the one of several lines, or the password field, which gives no suggestions. */
export const fieldOf = (mode) => ({ rich: 'rich', direct: 'secret' })[normalizeInputMode(mode)] || 'lines';
/** The type of the one field of the terminal: a password field gives no suggestions. */
export const inputTypeOf = (mode) => (normalizeInputMode(mode) === 'direct' ? 'password' : 'text');

const read = (storage, key) => { try { return storage.getItem(key); } catch { return null; } };
const write = (storage, key, v) => { try { storage.setItem(key, v); } catch { /* this page only */ } };
export const loadInputMode = (storage) => normalizeInputMode(read(storage, MODE_KEY));
export const saveInputMode = (storage, mode) => write(storage, MODE_KEY, normalizeInputMode(mode));
/** Auto keyboard is on unless the person turned it off. */
export const loadAutoKb = (storage) => read(storage, AUTO_KEY) !== '0';
export const saveAutoKb = (storage, on) => write(storage, AUTO_KEY, on ? '1' : '0');

/** The text of the field: a plain field has a value, the rich one has its text. */
export const kbValue = (node) => (node.isContentEditable ? node.textContent : node.value);
export const setKbValue = (node, v) => { if (node.isContentEditable) node.textContent = v; else node.value = v; };
