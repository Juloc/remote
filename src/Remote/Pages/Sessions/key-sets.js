/* =====================================================================
 * The keys that fit the program in front, on a phone (docs/DECISIONS.md 43), without a DOM (tests/frontend/session/key-sets.test.mjs). One table: which programs (process or class name), which keys (the same
 * form as the rows of key-rows.js: { label, type, value }, key = a text for the label, de = the combination for a person whose pages are German, where the program's own differs).
 * A person's own row always wins: with one, the fitting set is a second page of the row. A switch in the menu turns it off, kept on this device.
 * ===================================================================== */
const chord = (label, value, key, more = {}) => ({ label, type: 'chord', value, ...(key ? { key } : {}), ...more });
const UNDO = chord('Undo', 'ctrl+z', 'rs.js.fit.undo'), COPY = chord('Copy', 'ctrl+c', 'rs.js.fit.copy'), SAVE = chord('Save', 'ctrl+s', 'rs.js.fit.save');
const BACK = chord('Back', 'alt+left', 'rs.js.fit.back');
const CTRL = { label: 'Ctrl', type: 'mod', value: 'ctrl' }, ALT = { label: 'Alt', type: 'mod', value: 'alt' };
const textKeys = (bold, de) => [UNDO, chord('Bold', bold, 'rs.js.fit.bold', de ? { de } : {}), COPY, SAVE, CTRL, ALT];

/** The first set whose `names` holds a name of the window wins; a name is matched as a whole, never as a part. */
export const KEY_SETS = [
  { id: 'terminal', names: ['terminal', 'gnome-terminal', 'gnome-terminal-server', 'ptyxis', 'konsole', 'xfce4-terminal', 'mate-terminal', 'lxterminal', 'qterminal', 'terminator', 'tilix', 'alacritty', 'kitty', 'xterm', 'windowsterminal', 'cmd', 'powershell', 'pwsh', 'console'],
    items: [chord('Esc', 'esc'), CTRL, chord('Tab', 'tab'), chord('|', '|'), chord('/', '/'), chord('~', '~'), chord('-', '-'), chord('↑', 'up'), chord('↓', 'down'), chord('Ctrl+C', 'ctrl+c')] },
  // Word's bold is another combination in its German version
  { id: 'word', names: ['winword', 'word'], items: textKeys('ctrl+b', 'ctrl+shift+f') },
  { id: 'text', names: ['soffice', 'libreoffice-writer', 'writer', 'swriter', 'onlyoffice', 'wordpad', 'notepad', 'notepad++', 'gedit', 'gnome-text-editor', 'kate', 'kwrite', 'mousepad', 'xed', 'pluma', 'leafpad'], items: textKeys('ctrl+b') },
  { id: 'browser', names: ['firefox', 'firefox-esr', 'chrome', 'google-chrome', 'chromium', 'chromium-browser', 'msedge', 'microsoft-edge', 'brave', 'brave-browser', 'opera', 'vivaldi', 'vivaldi-stable', 'librewolf', 'epiphany'],
    items: [BACK, chord('Reload', 'ctrl+r', 'rs.js.fit.reload'), chord('New tab', 'ctrl+t', 'rs.js.fit.newtab'), chord('Address', 'ctrl+l', 'rs.js.fit.address'), chord('F5', 'f5')] },
  { id: 'files', names: ['explorer', 'nautilus', 'files', 'dolphin', 'thunar', 'nemo', 'caja', 'pcmanfm', 'pcmanfm-qt'],
    items: [BACK, chord('Up', 'alt+up', 'rs.js.fit.parent'), chord('Rename', 'f2', 'rs.js.fit.rename'), chord('New folder', 'ctrl+shift+n', 'rs.js.fit.newfolder'), COPY, chord('Paste', 'ctrl+v', 'rs.js.fit.paste'), chord('Del', 'delete')] },
];

/** A process or class name without path, ".exe" and ".desktop"; of a reverse domain name ("org.gnome.Nautilus") also the last part. */
function namesOf(raw) {
  if (typeof raw !== 'string' || !raw) return [];
  const n = raw.toLowerCase().split(/[/\\]/).pop().replace(/\.(exe|desktop)$/, '');
  const dotted = n.split('.');
  return dotted.length > 2 ? [n, dotted[dotted.length - 1]] : [n];
}

const itemsFor = (set, lang) => set.items.map((i) => (lang === 'de' && i.de ? { ...i, value: i.de } : i));

/** The set by its id, as the pages use it: { id, name, items }. */
export function setById(id, name, lang) {
  const set = KEY_SETS.find((s) => s.id === id);
  return set ? { id: set.id, name, items: itemsFor(set, lang) } : null;
}

/**
 * The set for the window in front of the machine, or null (today's row). windows and apps: what the agent told (foreign data: compared as text only).
 * @returns {{id: string, name: string, items: object[]}|null}
 */
export function fitFor(windows, apps, lang) {
  const win = (Array.isArray(windows) ? windows : []).find((w) => w && w.active && !w.minimized);
  if (!win) return null;
  const list = (Array.isArray(apps) ? apps : []).filter((a) => a && typeof a === 'object');
  const cls = typeof win.class === 'string' ? win.class.toLowerCase() : '';
  const app = cls ? list.find((a) => [a.wmclass, a.id].some((v) => typeof v === 'string' && v.toLowerCase().replace(/\.desktop$/, '') === cls)) : null;
  const names = [win.class, win.app, app?.wmclass, app?.id].flatMap(namesOf);
  const set = KEY_SETS.find((s) => s.names.some((n) => names.includes(n)));
  if (!set) return null;
  const name = [app?.name, win.app, win.class].find((v) => typeof v === 'string' && v) || '';
  return setById(set.id, name.slice(0, 40), lang);
}

const identity = (k) => `${k.type}|${String(k.value).toLowerCase()}`;
/** Whether the person changed the key row itself. */
export const hasOwnRow = (items, defaults) => items.map(identity).join(' ') !== defaults.map(identity).join(' ');

/** The keys of the own row that every set keeps at its end: the menu and the unfold. */
const KEEP = ['menu', 'rows'];

/**
 * What the key row shows. own: the items of the person's row, defaults: the row as it comes, fit: a set or null, on: the switch, page: the page the person turned to.
 * @returns {{ pages: number, page: number, fitted: boolean, items: object[], name: string }}
 */
export function barModel({ own, defaults, fit, on = true, page = 0 }) {
  const today = { pages: 1, page: 0, fitted: false, items: own, name: '' };
  if (!fit || !on) return today;
  const set = [...fit.items, ...own.filter((k) => k.type === 'action' && KEEP.includes(String(k.value).toLowerCase()))];
  if (!hasOwnRow(own, defaults)) return { pages: 1, page: 0, fitted: true, items: set, name: fit.name };
  return page === 1 ? { pages: 2, page: 1, fitted: true, items: set, name: fit.name } : { ...today, pages: 2 };
}

const FIT_KEY = 'rs.keys.fit';
export const loadFitOn = (storage) => { try { return storage.getItem(FIT_KEY) !== '0'; } catch { return true; } };
export const saveFitOn = (storage, on) => { try { storage.setItem(FIT_KEY, on ? '1' : '0'); } catch { /* this page only */ } };
