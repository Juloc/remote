/* =====================================================================
 * What the menu of the terminal holds (docs/DECISIONS.md 43), without a DOM (tests/frontend/session/term-menu.test.mjs): only what fits what is under the pointer. Rarely used things are under "Mehr".
 * A row: { id, icon, key, params?, disabled?, arg? }; key is a text of Texts, arg says which server or terminal is meant.
 * ===================================================================== */

const row = (id, icon, key, more = {}) => ({ id, icon, key, ...more });

/** What the terminal menu always had, plus the folder and the search. */
function general({ selection }) {
  return {
    items: [row('paste', 'clipboard', 'rs.js.tm.paste'), row('files', 'folder', 'rs.js.tm.files'), row('search', 'search', 'rs.js.tm.search')],
    more: [...(selection ? [row('copy', 'copy', 'rs.js.tm.copy')] : []), row('pasteFile', 'upload', 'rs.js.tm.paste_file'), row('selectAll', 'file', 'rs.js.tm.select_all')],
  };
}

/** The general rows below "Mehr" of a menu that shows something else. */
const rest = (state) => { const g = general({ selection: false }); return [...g.items, ...g.more]; };

/**
 * @param state { target: { type: 'path'|'url'|'text'|'none', value?, name?, stat?: undefined (asking) | null (not there) | { isDir, isLink } }, selection: boolean,
 *   servers: [{ id, name }] (other SSH connections), terminals: [{ key, name }] (other open terminals of this browser) }
 * @returns {{ head: string|null, items: object[], more: object[] }}
 */
export function menuModel(state) {
  const { target, servers = [], terminals = [] } = state;
  const t = target?.type;
  if (t === 'url') {
    return { head: target.value, items: [row('open', 'external', 'rs.js.tm.open'), row('copyLink', 'copy', 'rs.js.tm.copy_link')], more: rest(state) };
  }
  if (t === 'text') {
    return {
      head: target.value,
      items: [row('copy', 'copy', 'rs.js.tm.copy'), row('pin', 'bookmark', 'rs.js.tm.pin'), ...terminals.map((x) => row('insert', 'terminal', 'rs.js.tm.insert_on', { arg: x.key, params: { name: x.name } }))],
      more: rest(state),
    };
  }
  if (t === 'path' && target.stat !== null) {
    const stat = target.stat, asking = stat === undefined, off = asking ? { disabled: true } : {};
    const items = [];
    if (!stat?.isLink) items.push(row('download', 'download', stat?.isDir ? 'rs.js.tm.download_zip' : 'rs.js.tm.download', { params: { name: target.name }, ...off }));
    items.push(row('show', 'folder', 'rs.js.tm.show', off));
    if (!stat?.isLink) items.push(...servers.map((s) => row('copyTo', 'monitor', 'rs.js.tm.copy_to', { arg: s.id, params: { name: s.name }, ...off })));
    items.push(row('copyPath', 'copy', 'rs.js.tm.copy_path', off));
    return { head: target.value, items, more: rest(state) };
  }
  return { head: null, ...general(state) };
}

const BIDI = /[\u061c\u200b-\u200f\u2028-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/;

/** The full value for the head of the menu: control and direction characters as signs, so nothing reads other than it is. */
export function visible(text) {
  return Array.from(String(text), (ch) => {
    const c = ch.codePointAt(0);
    if (c < 0x20) return String.fromCodePoint(0x2400 + c);
    if (c === 0x7f) return '\u2421';
    if ((c >= 0x80 && c <= 0x9f) || BIDI.test(ch)) return `‹U+${c.toString(16).toUpperCase().padStart(4, '0')}›`;
    return ch;
  }).join('');
}

export const MAX_INSERT = 64 * 1024;

/** A text that goes into the line of another terminal: one line, no control and no direction characters, so it is never run by itself. */
export function insertLine(text) {
  return String(text ?? '').slice(0, MAX_INSERT)
    .replace(/[\r\n\t\u2028\u2029\u000b\u000c\u0085]+$/g, '')
    .replace(/[\r\n\t\u2028\u2029\u000b\u000c\u0085]+/g, ' ')
    .replace(/[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '');
}
