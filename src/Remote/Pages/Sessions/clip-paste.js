/* =====================================================================
 * The one paste key (docs/DECISIONS.md 39): what is to be done with an entry of the history at a session, without doing it (tests/frontend/session/clip-paste.test.mjs). No DOM.
 * target: { kind: 'terminal'|'picture', conn: '<connection id>', bracketed?: boolean }; bracketed is the terminal's bracketed paste mode (xterm: term.modes.bracketedPasteMode).
 *   {do:'type', text}                 the terminal's own paste (TerminalView.paste)
 *   {do:'ask', why:'multiline', text} several lines and no bracketed paste: the person is asked first, a line must not run by itself
 *   {do:'upload', into:'cwd', thenType:'path', file?:{blob, name}, from?, ref?}   put there (term-upload.js), then afterUpload(paths); from/ref: the files are fetched from that session first
 *   {do:'clipboard+paste', text}      the machine's clipboard, then Ctrl+V
 *   {do:'image+paste', blob, name}    remote-send.js: sendFiles of this one picture (it pastes by itself when the person has that on)
 *   {do:'files+paste', from, ref}     the files fetched from that session into this machine's clipboard, then pasted
 *   {do:'files+fetch', entry}         files another page's session offers: fetched through that page, then pasted
 *   {do:'none', why}                  why: 'empty' | 'no_session' | 'no_bytes' | 'gone' | 'other_page' | 'same_machine' | 'path'
 * ===================================================================== */
import { pasteName, quotePaths } from './term-paste.js';

const none = (why) => ({ do: 'none', why });

/** Line ends as one kind, and no control characters but line break and tab: an escape sequence could end the bracketed paste. */
const clean = (text) => String(text).replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, '');

function imageName(entry) {
  if (entry.name) return entry.name;
  const ext = /^image\/(jpeg|bmp|gif|webp)$/.exec(entry.blob.type)?.[1];
  const name = pasteName(new Date(entry.at));
  return ext ? name.replace(/png$/, ext === 'jpeg' ? 'jpg' : ext) : name;
}

export function plan(entry, target) {
  if (!target || (target.kind !== 'terminal' && target.kind !== 'picture')) return none('no_session');
  if (!entry) return none('empty');
  const terminal = target.kind === 'terminal';
  if (entry.kind === 'text') {
    if (!terminal) return entry.text ? { do: 'clipboard+paste', text: entry.text } : none('empty');
    let text = clean(entry.text || '');
    if (!target.bracketed) text = text.replace(/\n+$/, '');
    if (!text) return none('empty');
    return !target.bracketed && text.includes('\n') ? { do: 'ask', why: 'multiline', text } : { do: 'type', text };
  }
  if (entry.kind === 'image') {
    if (!entry.blob) return none('no_bytes');
    const file = { blob: entry.blob, name: imageName(entry) };
    return terminal ? { do: 'upload', into: 'cwd', thenType: 'path', file } : { do: 'image+paste', ...file };
  }
  if (entry.kind !== 'files') return none('empty');
  if (entry.gone) return none('gone');
  if (!entry.here) return terminal ? none('other_page') : { do: 'files+fetch', entry: entry.id };          // only the page that holds the session can fetch them: it is asked (clip-files.js)
  const source = { from: entry.from.conn, ref: entry.ref };
  if (!terminal) return { do: 'files+paste', ...source };
  return entry.from.conn === target.conn ? none('same_machine') : { do: 'upload', into: 'cwd', thenType: 'path', ...source };
}

/** After an upload: the paths, quoted for the shell (term-paste.js), to be typed. */
export function afterUpload(paths) {
  const text = paths ? quotePaths(paths) : null;
  return text ? { do: 'type', text } : none('path');
}
