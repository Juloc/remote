/* =====================================================================
 * The combinations of the PC band's Combos menu (decision 22), without a DOM (tests/frontend/session/combos.test.mjs). They are keys of the one key store of the phone editor (key-rows.js, "rs.keyrows.v2"): a key of the
 * grid whose type is "chord" and whose value holds a "+" is a combination. The defaults carry a scope (desktop or terminal) like every key of the store, so a picture and a terminal each see theirs, and what the person adds or
 * edits on a phone or on a computer is seen by both.
 * ===================================================================== */
import { keyApplies } from './keys-shortcuts.js';

const chord = (label, value, scope) => ({ label, type: 'chord', value, scope });
/** The default combinations: a picture has the usual editing keys and Alt+Tab, a terminal the keys of a shell (as in JulOS 0.37). */
export const DEFAULT_COMBO_ITEMS = [
  chord('Ctrl+C', 'ctrl+c', 'desktop'), chord('Ctrl+V', 'ctrl+v', 'desktop'), chord('Ctrl+X', 'ctrl+x', 'desktop'), chord('Ctrl+A', 'ctrl+a', 'desktop'),
  chord('Ctrl+Z', 'ctrl+z', 'desktop'), chord('Ctrl+F', 'ctrl+f', 'desktop'), chord('Alt+Tab', 'alt+tab', 'desktop'),
  chord('Ctrl+C', 'ctrl+c', 'terminal'), chord('Ctrl+D', 'ctrl+d', 'terminal'), chord('Ctrl+Z', 'ctrl+z', 'terminal'), chord('Ctrl+L', 'ctrl+l', 'terminal'),
  chord('Ctrl+R', 'ctrl+r', 'terminal'), chord('Ctrl+Shift+T', 'ctrl+shift+t', 'terminal'),
];

export const isCombo = (def) => !!def && def.type === 'chord' && String(def.value).includes('+');

/** The combinations a kind ('desktop' | 'terminal') of a connection sees, in the order of the store: [{ def, ri, i }] (ri: the row, i: the place, for the editor). */
export function comboItems(rows, ctx) {
  const out = [];
  rows.forEach((row, ri) => { if (!row.fixed) row.items.forEach((def, i) => { if (isCombo(def) && keyApplies(def, ctx)) out.push({ def, ri, i }); }); });
  return out;
}
