/* =====================================================================
 * The one row of keys of a phone (the approved plan of the look, part 3), without a DOM (tests/frontend/session/phone-keys.test.mjs). The row is a row "phone" of the key layout (key-rows.js), so it is kept in this
 * browser and for the person on the server like every other key (docs/DECISIONS.md 35); as long as the person changed nothing there is no such row and the default stands.
 * ===================================================================== */
import { parseChord } from './keys-shortcuts.js';

export const ROW_ID = 'phone';
export const CUT = 0.62;          // how much of the last key is seen: one sees that the row goes on
export const MODS = ['ctrl', 'alt', 'shift', 'super'];

const k = (label, type, value) => ({ label, type, value });
const chord = (label, value) => k(label, 'chord', value);
const mod = (label, value) => k(label, 'mod', value);
const act = (label, value) => k(label, 'action', value);
const text = (label) => k(label, 'text', label);

export const DEFAULT_ROW = [
  chord('Esc', 'esc'), chord('Tab', 'tab'), chord('Enter', 'enter'), mod('Ctrl', 'ctrl'), mod('Alt', 'alt'), chord('←', 'left'), chord('↑', 'up'), chord('↓', 'down'), chord('→', 'right'),
  act('Paste', 'pastetext'), text('|'), text('/'), act('Touch', 'touchmode'), chord('Ctrl+C', 'ctrl+c'), chord('Del', 'delete'),
];

export const identity = (key) => `${key.type}|${key.type === 'text' ? key.value : String(key.value).toLowerCase()}`;

/** The keys of the row, as the person left them; else the default. */
export function rowKeys(rows) {
  const row = rows.find((r) => r.id === ROW_ID);
  return (row ? row.items : DEFAULT_ROW).map((x) => ({ ...x }));
}

/** A row a person made before Enter stood in it: it gets the key behind Tab (else in front). Once the person changes the row again it is theirs, with or without it. */
export function withEnter(items) {
  if (items.some((x) => identity(x) === 'chord|enter')) return items;
  const at = items.findIndex((x) => identity(x) === 'chord|tab') + 1;
  return [...items.slice(0, at), chord('Enter', 'enter'), ...items.slice(at)];
}

/** The layout with this row in it. The row is "fixed" so the lists of combinations and actions do not take its keys for theirs. */
export function withRow(rows, items) {
  const row = { id: ROW_ID, fixed: true, items: items.map((x) => ({ ...x })) };
  return rows.some((r) => r.id === ROW_ID) ? rows.map((r) => (r.id === ROW_ID ? row : r)) : [...rows, row];
}

/** A key in or out of the row (by what it does, not by its name). */
export function toggleKey(items, key) {
  const id = identity(key);
  return items.some((x) => identity(x) === id) ? items.filter((x) => identity(x) !== id) : [...items, { ...key }];
}

/** The keys that only make sense where the thing they do exists: a terminal has no touch mode, no photo, no folder. */
export function shownKeys(items, { terminal = false, has = () => true } = {}) {
  return items.filter((x) => x.type !== 'action' || (!(terminal && x.value === 'touchmode') && has(x.value)));
}

/**
 * How much wider each key gets so that the last one that shows is cut at CUT of its width: `widths` are the keys as they are, `space` what the row has.
 * 0 when all of them fit.
 */
export function extraWidth(widths, space, cut = CUT) {
  if (!space || widths.reduce((a, b) => a + b, 0) <= space) return 0;
  let n = 0, sum = 0;
  while (n < widths.length - 1 && sum + widths[n] + widths[n + 1] * cut <= space) sum += widths[n++];
  return Math.max(0, Math.floor(((space - sum - widths[n] * cut) / (n + cut)) * 100) / 100);
}

/** The keys one can put into the row, in their groups; "own" is filled by the caller with what the person made. */
export const CHOOSER = {
  keys: [
    chord('Esc', 'esc'), chord('Tab', 'tab'), mod('Ctrl', 'ctrl'), mod('Alt', 'alt'), mod('Shift', 'shift'), mod('Win', 'super'), chord('←', 'left'), chord('↑', 'up'), chord('↓', 'down'), chord('→', 'right'),
    chord('Enter', 'enter'), chord('Del', 'delete'), chord('Home', 'home'), chord('End', 'end'), chord('PgUp', 'pageup'), chord('PgDn', 'pagedown'), text('|'), text('/'), text('-'), text('~'),
    ...Array.from({ length: 12 }, (_, i) => chord('F' + (i + 1), 'f' + (i + 1))),
  ],
  combos: [
    chord('Ctrl+C', 'ctrl+c'), chord('Ctrl+V', 'ctrl+v'), chord('Ctrl+X', 'ctrl+x'), chord('Ctrl+A', 'ctrl+a'), chord('Ctrl+Z', 'ctrl+z'), chord('Ctrl+D', 'ctrl+d'), chord('Ctrl+F', 'ctrl+f'),
    chord('Alt+Tab', 'alt+tab'), chord('Alt+F4', 'alt+f4'), chord('Ctrl+Alt+Del', 'ctrl+alt+delete'), chord('Ctrl+Shift+T', 'ctrl+shift+t'),
  ],
  actions: [
    act('Paste', 'pastetext'), act('Touch', 'touchmode'), act('Photo', 'photo'), act('File', 'sendfile'), act('Folder', 'sendfolder'), act('Clipboard', 'clip'), act('Full screen', 'fullscreen'), act('Zoom out', 'zoomout'), act('Zoom in', 'zoomin'),
  ],
};

/** A key a person made from the held keys and a typed key ("T", "F5", "home"); null when the machine could not press it. */
export function ownKey(mods, typed) {
  const word = String(typed || '').trim();
  if (!word) return null;
  const parts = [...mods, word.length === 1 ? word.toLowerCase() : word];
  const value = parts.join('+').toLowerCase();
  try { if (!parseChord(value).length) return null; } catch { return null; }
  const NAMES = { ctrl: 'Ctrl', alt: 'Alt', shift: 'Shift', super: 'Win' };
  const label = [...mods.map((m) => NAMES[m] || m), word.length === 1 && mods.length ? word.toUpperCase() : word].join('+');
  return { label: label.slice(0, 24), type: 'chord', value: mods.length || word.length > 1 ? value : word.toLowerCase() };
}
