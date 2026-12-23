/* =====================================================================
 * What is under the pointer in a terminal (docs/DECISIONS.md 43), without a DOM (tests/frontend/session/term-context.test.mjs): a web address or a path, found in the line of the buffer around a column.
 * The text of a terminal is foreign: this only reads it and says what it looks like. A path is only offered; whether it exists is asked of the server (term-actions.js).
 *
 * A row is { wrapped, cells: [{ ch, w, x }] }: one cell per character on the screen (w = 2 for a wide one, x its column). readRow makes it from a line of xterm.js.
 * contextAt(getRow, row, col, { cwd }) -> null or { kind: 'url'|'path', value, path, name, sure, start: {row, col}, end: {row, col} (behind the last cell) }
 *   value: as it is written (unescaped), path: what the server is asked for (absolute, or relative to the home folder), sure: it clearly looks like one (only these are underlined).
 * ===================================================================== */
export const MAX_ROWS = 24;
export const MAX_VALUE = 1024;

/** A line of xterm.js as a row; the second cell of a wide character has width 0 and is left out. */
export function readRow(line) {
  if (!line) return null;
  const cells = [];
  for (let x = 0; x < line.length; x++) {
    const c = line.getCell(x);
    if (!c) continue;
    const w = c.getWidth();
    if (w === 0) continue;
    cells.push({ ch: c.getChars() || ' ', w, x, empty: !c.getChars() });
  }
  return { wrapped: !!line.isWrapped, cells };
}

/** The wrapped rows around `row` as one text, with the cell of every UTF-16 unit. cutStart/cutEnd: the line is longer than what was read. */
export function joinRows(getRow, row) {
  let first = row;
  while (first > 0 && row - first < MAX_ROWS / 2 && getRow(first)?.wrapped) first--;
  const cutStart = first > 0 && !!getRow(first)?.wrapped;
  let text = '', cutEnd = false;
  const map = [];
  for (let y = first; ; y++) {
    const r = getRow(y);
    if (!r) break;
    const next = getRow(y + 1), more = !!next?.wrapped;
    let cells = r.cells;
    // a wide character that did not fit leaves the last cell of the row empty: it is not a space of the text
    if (more && cells.length && cells[cells.length - 1].empty && next.cells[0]?.w === 2) cells = cells.slice(0, -1);
    for (const c of cells) {
      text += c.ch;
      for (let i = 0; i < c.ch.length; i++) map.push({ row: y, col: c.x, w: c.w });
    }
    if (!more) break;
    if (y - first + 1 >= MAX_ROWS) { cutEnd = true; break; }
  }
  return { text, map, cutStart, cutEnd };
}

const indexAt = (map, row, col) => map.findIndex((m) => m.row === row && col >= m.col && col < m.col + m.w);

const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;
const URL_END = /[\s<>"'`|\u2500-\u257f\u0000-\u001f\u007f-\u009f]/;

/** Brackets and punctuation at the end that belong to the sentence, not to the thing. A closing bracket stays when its opening one is inside. */
function trimEnd(s) {
  for (;;) {
    const c = s[s.length - 1];
    if (c === undefined) return s;
    if ('.,;:!?\'`'.includes(c)) { s = s.slice(0, -1); continue; }
    const open = { ')': '(', ']': '[', '}': '{' }[c];
    if (open && s.split(c).length > s.split(open).length) { s = s.slice(0, -1); continue; }
    return s;
  }
}

/** The web address around index i, only http and https. */
function urlAt(text, i) {
  const re = /(?<![A-Za-z0-9+.-])https?:\/\//gi;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    let end = m.index + m[0].length;
    while (end < text.length && !URL_END.test(text[end])) end++;
    const value = trimEnd(text.slice(m.index, end));
    if (i < m.index || i >= m.index + value.length || value.length > 4096) continue;
    let u = null;
    try { u = new URL(value); } catch { continue; }
    if ((u.protocol !== 'http:' && u.protocol !== 'https:') || !u.hostname) continue;
    return { value, start: m.index, end: m.index + value.length };
  }
  return null;
}

const ESCAPABLE = ' \t\'"()&;|<>$`\\!*?[]{}#';
const BREAK = /[\s|<>;"\u2500-\u257f]/;

/** The word around index i as a shell would read it: quoted and escaped names keep their spaces. */
export function wordAt(text, i) {
  let p = 0;
  while (p < text.length) {
    const c = text[p];
    if ((c === '\'' || c === '"' || c === '`') && (p === 0 || /[\s=([{:]/.test(text[p - 1]))) {
      let q = text.indexOf(c, p + 1);
      while (q > 0 && q + 1 < text.length && !/[\s,;:.!?)\]}|]/.test(text[q + 1])) q = text.indexOf(c, q + 1);
      if (q > p + 1) {
        if (i >= p && i <= q) return { value: text.slice(p + 1, q), start: p + 1, end: q, quoted: true };
        p = q + 1;
        continue;
      }
    }
    if (BREAK.test(c)) { p++; continue; }
    const start = p;
    let value = '', escaped = false;
    while (p < text.length) {
      if (text[p] === '\\' && p + 1 < text.length && ESCAPABLE.includes(text[p + 1])) { value += text[p + 1]; p += 2; escaped = true; continue; }
      if (BREAK.test(text[p])) break;
      value += text[p++];
    }
    if (i >= start && i < p) return { value, start, end: p, escaped };
  }
  return null;
}

/** A folder of OSC 7 and a relative name. */
const join = (folder, rest) => (folder.replace(/\/+$/, '') + '/' + rest);

/** What a word is as a path, or null. cwd: the folder of the shell (null: unknown, then only absolute and ~ paths). */
export function asPath(word, cwd) {
  let { value: v, start, end } = word;
  const { quoted = false, escaped = false } = word;
  const cutFront = (n) => { v = v.slice(n); start += n; };
  const cutBack = (to) => { end -= v.length - to.length; v = to; };
  if (!quoted) {
    cutFront(v.length - v.replace(/^[([{'`,=]+/, '').length);
    const eq = v.indexOf('=');
    if (eq >= 0 && /^(\/|~\/|\.\/)/.test(v.slice(eq + 1))) cutFront(eq + 1);
    cutBack(trimEnd(v));
  }
  cutBack(v.replace(/(:\d+){1,2}:?$/, ''));
  if (!quoted) cutBack(trimEnd(v));
  if (!v || v.length > MAX_VALUE || CONTROL.test(v) || v.includes('\\') || v.includes('://')) return null;
  if (/^[^/]*:/.test(v)) return null;          // a colon before the first slash: javascript:, file:, data:, user@host:path
  if (v.startsWith('//') || /^[/.]+$/.test(v) || v.split('/').includes('..')) return null;
  const plain = v.replace(/\/+$/, '');
  const name = plain.slice(plain.lastIndexOf('/') + 1) || '~';
  const looks = v.includes('/') || /\.(?=[A-Za-z0-9_-]{0,9}[A-Za-z])[A-Za-z0-9_-]{1,10}$/.test(v);
  const found = (path, sure) => ({ value: v, path, name, sure, start, end });
  if (v.startsWith('/')) return found(plain, true);
  if (v === '~' || v.startsWith('~/')) return found(plain.slice(2), true);
  if (v.startsWith('~') || v.startsWith('$') || !cwd) return null;
  if (v.startsWith('-') && !quoted) return null;          // an option, not a name
  const rel = plain.replace(/^(\.\/)+/, '');
  if (!rel || rel === '.') return null;
  const path = join(cwd, rel);
  if (path.length > MAX_VALUE) return null;
  if (looks) return found(path, true);
  if (quoted || escaped) return found(path, false);
  return /^[\p{L}\p{N}_.@+][\p{L}\p{N}_.@+-]+$/u.test(v) && /\p{L}/u.test(v) ? found(path, false) : null;
}

export function contextAt(getRow, row, col, { cwd = null } = {}) {
  const { text, map, cutStart, cutEnd } = joinRows(getRow, row);
  const i = indexAt(map, row, col);
  if (i < 0) return null;
  const range = (start, end) => ({ start: { row: map[start].row, col: map[start].col }, end: { row: map[end - 1].row, col: map[end - 1].col + map[end - 1].w } });
  const cut = (start, end) => (cutStart && start === 0) || (cutEnd && end >= text.length);
  const url = urlAt(text, i);          // a web address wins over a path inside it
  if (url) return cut(url.start, url.end) ? null : { kind: 'url', value: url.value, path: '', name: '', sure: true, ...range(url.start, url.end) };
  const word = wordAt(text, i);
  if (!word) return null;
  const p = asPath(word, cwd);
  if (!p || cut(p.start, p.end) || p.end <= p.start) return null;
  if (!word.quoted && (i < p.start || i >= p.end)) return null;
  return { kind: 'path', value: p.value, path: p.path, name: p.name, sure: p.sure, ...range(p.start, p.end) };
}
