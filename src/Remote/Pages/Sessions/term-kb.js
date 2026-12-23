/* =====================================================================
 * Typing into the terminal with the keyboard of a phone (as externalKeyboard did in JulOS 0.37): an own text field holds what was typed and every change is compared with the state before (kb-input.js), so swiping,
 * a correction, umlauts and a dictated sentence reach the shell once and complete, as "so many backspaces, then this text". A hardware keyboard works in the same field. No DOM of its own: the field comes from the caller.
 * ===================================================================== */
import { KbSync } from './kb-input.js';

/** Named keys of a keyboard -> X11 keysym. */
export const KEYS = {
  Enter: 0xff0d, Tab: 0xff09, Backspace: 0xff08, Escape: 0xff1b, Delete: 0xffff, Insert: 0xff63, Home: 0xff50, End: 0xff57, PageUp: 0xff55, PageDown: 0xff56,
  ArrowLeft: 0xff51, ArrowUp: 0xff52, ArrowRight: 0xff53, ArrowDown: 0xff54,
  ...Object.fromEntries(Array.from({ length: 12 }, (_, i) => ['F' + (i + 1), 0xffbe + i])),
};

/**
 * @param field a text input (value, type, addEventListener)
 * @param io { ready(), typed(back, add) -> true when what was added went in changed (Ctrl of the key rows), key(sym, mods), char(ch, mods), shortcut(e) -> false when the terminal took the key }
 */
export function createTermKeyboard(field, io, { type = 'text' } = {}) {
  const sync = new KbSync();
  let composing = false, stale = false, secret = false;
  field.type = type;

  function clear() { field.value = ''; sync.clear(); stale = false; }
  /** Something else reached the shell: what the field holds is no longer the end of the line. Never while the keyboard composes, it would put the word in twice. */
  function forget() { if (composing) stale = true; else clear(); }
  function enter() { clear(); io.key(KEYS.Enter, {}); }
  function compare() {
    if (!io.ready()) { clear(); return; }
    const r = sync.feed(field.value, { composing });
    const changed = (r.back || r.add) && io.typed(r.back, r.add.replace(/\n/g, '\r'));
    if (r.reset) clear(); else if (changed) forget();
  }

  field.addEventListener('compositionstart', () => { composing = true; });
  field.addEventListener('compositionend', () => { composing = false; compare(); if (stale) clear(); });
  field.addEventListener('input', (e) => { if (e.isComposing) composing = true; compare(); });
  field.addEventListener('blur', () => { composing = false; clear(); });
  field.addEventListener('beforeinput', (e) => {
    if (e.isComposing || !io.ready()) return;
    if (e.inputType === 'insertLineBreak' || e.inputType === 'insertParagraph') { e.preventDefault(); enter(); }
    else if (e.inputType === 'deleteContentBackward' && !field.value) { e.preventDefault(); io.key(KEYS.Backspace, {}); }        // an empty field reports no change
  });
  field.addEventListener('keydown', (e) => {
    if (e.isComposing || e.keyCode === 229 || !io.ready()) return;
    if (!io.shortcut(e)) { e.stopPropagation(); return; }
    const altGr = !!e.getModifierState?.('AltGraph');       // AltGr writes characters such as @: they come through the field
    const mods = altGr ? {} : { ctrl: e.ctrlKey, alt: e.altKey, shift: e.shiftKey };
    const sym = KEYS[e.key];
    if (sym) {
      if (sym === KEYS.Backspace && field.value && !mods.ctrl && !mods.alt) return;      // the change of the field brings it
      e.preventDefault(); e.stopPropagation(); clear(); io.key(sym, mods);
    } else if ((mods.ctrl || mods.alt) && [...e.key].length === 1) {
      e.preventDefault(); e.stopPropagation(); clear(); io.char(e.key.toLowerCase(), mods);
    }
  });

  return {
    field, forget,
    /** A password is asked for: the keyboard of the device neither suggests nor learns it. */
    secret(on) { if (on === secret || composing) return; secret = on; clear(); field.type = on ? 'password' : type; },
  };
}
