/* =====================================================================
 * The menu "Zwischenablage" of both session pages (docs/DECISIONS.md 38, 39 and 50, the approved plan part 2): a search, one line per entry with where it was copied, a pin and an arrow; the pinned ones first. The field to type or send
 * text by hand comes only where the browser does not let the page read the clipboard. A press on an entry pastes it (clip-wire.js). Texts only as textContent (SEC-05).
 * ===================================================================== */
import { el } from './session-core.js';
import { icon } from './sicons.js';
import { sign } from './session-signs.js';
import { colourOf, labelOf } from '../c/ServerMark.js';
import { downloadName } from './clip-incoming.js';
import { fmtSize } from './clip-send.js';
import { pasteName } from './term-paste.js';

const ASK_LINES = 12;

/**
 * @param {{t: Function, sheet: object (a handle of side-panel.js), say: (text:string)=>void, history: object, pins: object, insert: (entry:object)=>Promise<object>,
 *   copyText: (text:string)=>Promise<void>, copyImage: (blob:Blob)=>Promise<void>, saveBlob: (blob:Blob, name:string)=>void,
 *   files?: {rows: (ref:string)=>object[]|null, download: (path:string, label:string, name:string)=>void, busy: ()=>boolean},
 *   tools: {sendText: (text:string)=>string, typeText: (text:string)=>Promise<boolean>, pickPhoto?: ()=>void, pickFiles: ()=>void, pickFolder?: ()=>void, pasteImage?: ()=>void, sendFiles?: (files: FileList)=>void,
 *     autoPaste?: {on: ()=>boolean, set: (on:boolean)=>void}, selection?: ()=>string}}} a  files: what the machine offers now; selection: the terminal's marked text
 */
export function buildClipSheet(a) {
  const t = a.t, urls = new Map();
  let list = null, field = null, fold = null, question = null, menu = '';          // menu: the key of the entry whose actions are open
  const btn = (ic, label, cls = '', run) => { const b = el('button', 'btn ' + cls); b.type = 'button'; b.append(icon(ic), document.createTextNode(label)); if (run) b.addEventListener('click', run); return b; };

  const urlOf = (id, blob) => { if (!urls.has(id)) urls.set(id, URL.createObjectURL(blob)); return urls.get(id); };
  function dropUrls(keep) { for (const [id, url] of urls) if (!keep.has(id)) { URL.revokeObjectURL(url); urls.delete(id); } }

  let query = '';
  const small = (name, label, run, cls = '') => { const b = el('button', 'xib ' + cls); b.type = 'button'; b.title = label; b.setAttribute('aria-label', label); b.append(sign(name)); b.addEventListener('click', run); return b; };
  const pill = (name, label, run, cls = '') => { const b = el('button', 'mb ' + cls); b.type = 'button'; b.append(sign(name), document.createTextNode(label)); b.addEventListener('click', run); return b; };
  /** Where it was copied: the letters of the computer in its colour, or the sign of this device. */
  function origin(e) {
    const o = e.from, computer = o && o.kind !== 'device' && o.name;
    const tag = el('span', computer ? 'og m cat-' + colourOf(o.conn, a.markOf?.(o.conn)?.colour) : 'og', computer ? labelOf(o.name, a.markOf?.(o.conn)?.label) : '');
    tag.title = computer ? o.name : t(o ? 'rs.js.clip_from_device' : 'rs.js.clip_all_devices');
    if (!computer) tag.append(sign(!o ? 'pin' : a.phone?.() ? 'phone' : 'laptop'));
    return tag;
  }

  /** One entry in one line: a press pastes it; the pin keeps it, the arrow, a long press or a right click opens what else can be done. */
  function row(key, entry, { pinned = false, actions, pin }) {
    const open = menu === key, wrap = el('li', 'ci' + (open ? ' open' : '') + (entry.gone ? ' gone' : '')), line = el('div', 'cr'), go = el('button', 'go'); go.type = 'button'; go.title = t('rs.js.paste');
    let lead, words;
    if (entry.kind === 'image' && (entry.preview || entry.blob)) { lead = el('img', 'xshot'); lead.src = urlOf(entry.id, entry.preview || entry.blob); lead.alt = ''; } else { lead = el('span', 'xk ' + (entry.kind === 'text' ? 'text' : entry.kind === 'image' ? 'im' : 'file')); lead.append(sign(entry.kind === 'text' ? 'text' : entry.kind === 'image' ? 'image' : 'file')); }
    if (entry.kind === 'text') { words = el('span', 'cut grow', entry.text === null ? t('rs.js.clip_unreadable') : entry.text.slice(0, 300).replace(/\s+/g, ' ')); if (entry.text !== null) words.title = entry.text.slice(0, 2000); } else words = el('span', 'cut grow', entry.name || t('rs.js.clip_picture'));
    go.append(lead, words, origin(pinned ? {} : entry));
    go.disabled = entry.kind === 'text' && entry.text === null;
    go.addEventListener('click', async () => {
      const p = await a.insert(entry);
      if (p && p.do !== 'none' && p.do !== 'ask') a.sheet.done();
    });
    const toggle = () => { menu = open ? '' : key; paint(); };
    const more = small(open ? 'up' : 'down', t('rs.js.clip_more'), toggle); more.setAttribute('aria-expanded', String(open));
    line.append(go, ...(pin ? [pin] : []), more);
    line.addEventListener('contextmenu', (ev) => { ev.preventDefault(); toggle(); });
    wrap.append(line);
    if (open) { const acts = el('div', 'ca'); acts.append(...actions); wrap.append(acts); }
    return wrap;
  }

  function fileRows(entry) {
    const rows = entry.here && !entry.gone ? a.files?.rows(entry.ref) : null;
    if (!rows) return entry.gone ? [el('p', 'mout', t('rs.js.clip_none_gone'))] : [];
    const out = rows.map((r) => { const b = pill('download', `${r.dir ? r.name + '/' : r.name}${r.size >= 0 ? ' (' + fmtSize(r.size) + ')' : ''}`, () => a.files.download(r.path, downloadName(r), downloadName(r))); b.disabled = a.files.busy(); return b; });
    if (rows.length > 1) { const all = pill('archive', t('rs.js.clip_save_all'), () => a.files.download('', t('rs.js.clip_zip_name'), t('rs.js.clip_zip_name'))); all.disabled = a.files.busy(); out.push(all); }
    return out;
  }
  const pinFailed = (code) => t(code === 'pins.full' ? 'rs.err.pins.full' : code === 'too_long' ? 'rs.js.clip_pin_long' : 'rs.js.clip_pin_failed');
  const typeIt = async (text) => { a.sheet.done(); a.say((await a.tools.typeText(text)) ? t('rs.js.clip_typed') : t('rs.js.clip_offline')); };          // the keys must reach the machine, not this panel
  const textActions = (text) => [pill('kb', t('rs.js.clip_type'), () => typeIt(text)), pill('copy', t('rs.js.clip_copy_here'), () => a.copyText(text)), ...(a.others?.() || []).slice(0, 3).map((o) => { const b = pill('right', o.name, () => { o.give(text); a.say(t('rs.js.clip_given', { name: o.name })); }); b.title = t('rs.js.clip_give', { name: o.name }); return b; })];

  function historyRow(e) {
    const actions = [];
    if (e.kind === 'text') actions.push(...textActions(e.text));
    if (e.kind === 'image' && e.blob) actions.push(pill('copy', t('rs.js.clip_copy_here'), () => a.copyImage(e.blob)), pill('download', t('rs.js.clip_save'), () => a.saveBlob(e.blob, e.name || pasteName(new Date(e.at)))));
    if (e.kind === 'files') actions.push(...fileRows(e));
    actions.push(pill('trash', t('rs.js.clip_remove'), () => { menu = ''; a.history.remove(e.id); }, 'danger'));
    const pin = e.kind === 'text' ? small('pin', t('rs.js.clip_pin'), async () => { const r = await a.pins.add(e.text); a.say(r.ok ? t('rs.js.clip_pin_done') : pinFailed(r.code)); }) : null;
    return row('h' + e.id, e, { actions, pin });
  }
  function pinRow(p) {
    const unpin = async () => { const r = await a.pins.remove(p.id); if (!r.ok) a.say(pinFailed(r.code)); };
    const pin = small('pin', t('rs.js.clip_unpin'), unpin, 'on'); pin.disabled = !!p.pending;
    return row('p' + p.id, { id: p.id, kind: 'text', text: p.text }, { pinned: true, pin, actions: [...(p.text === null ? [] : textActions(p.text)), pill('trash', t('rs.js.clip_unpin'), unpin, 'danger')] });
  }

  function questionBox() {
    const box = el('div', 'clip-ask'); box.setAttribute('role', 'alertdialog');
    const lines = question.text.replace(/\n+$/, '').split('\n');
    box.append(el('p', 'clip-ask-title', t('rs.js.clip_ask', { n: lines.length })));
    box.append(el('pre', '', lines.slice(0, ASK_LINES).join('\n') + (lines.length > ASK_LINES ? '\n…' : '')));
    const acts = el('div', 'cacts');
    const answer = (yes) => { const q = question; question = null; paint(); if (yes) { q.run(); a.sheet.done(); } };
    acts.append(btn('x', t('rs.js.cancel'), '', () => answer(false)), btn('check', t('rs.js.paste'), 'go', () => answer(true)));
    box.append(acts);
    return box;
  }

  /** The list: what is pinned first, then what was copied; the search looks at the words and the names. */
  function paint() {
    if (!list) return;
    const entries = a.history.list(), pins = a.pins.list(), q = query.trim().toLowerCase(), has = (x) => !q || String(x.text ?? x.name ?? '').toLowerCase().includes(q);
    dropUrls(new Set(entries.map((e) => e.id)));
    const kept = new Set(pins.map((p) => p.text)), rows = [...pins.filter(has).map(pinRow), ...entries.filter((e) => has(e) && !(e.kind === 'text' && kept.has(e.text.trim()))).map(historyRow)];
    const ul = el('ul', 'cl'); ul.append(...rows);
    list.replaceChildren(...(question ? [questionBox()] : []), rows.length ? ul : el('p', 'mout', t(q ? 'rs.js.clip_none_found' : 'rs.js.clip_history_empty')));
    clear.disabled = !entries.length;
  }
  let clear = null;
  function headRow() {
    const box = el('div', 'cse'), field = el('label', 'xse'), input = el('input'); input.type = 'search'; input.placeholder = t('rs.js.clip_search'); input.value = query; input.setAttribute('aria-label', t('rs.js.clip_search'));
    input.addEventListener('input', () => { query = input.value; paint(); });
    field.append(sign('search'), input);
    clear = el('button', 'mb', t('rs.js.clip_clear_short')); clear.type = 'button'; clear.title = t('rs.js.clip_clear'); clear.addEventListener('click', () => { menu = ''; a.history.clear(); });
    box.append(field, clear); return box;
  }
  /** Which way the clipboard goes in this session: both, only to the computer, only from it. */
  function directionRow() {
    const d = a.tools.direction; if (!d) return [];
    const box = el('div', 'mlab'), seg = el('div', 'fsw'), marks = () => { for (const b of seg.children) { b.className = d.get() === b.dataset.v ? 'on' : ''; b.setAttribute('aria-pressed', String(d.get() === b.dataset.v)); } };
    for (const [v, key] of [['both', 'rs.js.clip_both'], ['to', 'rs.js.clip_only_to'], ['from', 'rs.js.clip_only_from']]) { const b = el('button', '', t(key)); b.type = 'button'; b.dataset.v = v; b.addEventListener('click', () => { d.set(v); marks(); }); seg.append(b); }
    marks(); box.append(el('span', '', t('rs.js.clip_direction')), seg); return [box];
  }
  /** A photo that went to the machine is pasted there at once (kept on this device). */
  function photoRow() {
    const x = a.tools.autoPaste; if (!x || a.phone?.()) return [];          // the phone's sheet has the same switch below
    const b = el('button', 'mr'), sw = el('span', 'sw'); b.type = 'button'; b.setAttribute('role', 'switch');
    const marks = () => { b.setAttribute('aria-checked', String(x.on())); sw.classList.toggle('on', x.on()); };
    b.append(sign('image'), el('span', 'cut grow', t('rs.js.sm.auto_photo')), sw); b.addEventListener('click', () => { x.set(!x.on()); marks(); }); marks(); return [b];
  }

  function folded() {
    const x = a.tools, box = el('details', 'clip-fold');
    box.append(el('summary', '', t('rs.js.clip_fold')));
    const fw = el('div', 'field'), lab = el('label', 'sr-only', t('rs.js.clip_field')); field = el('textarea', 'textarea'); field.id = 'rs-clip-field'; lab.htmlFor = field.id; field.placeholder = t('rs.js.clip_field'); field.spellcheck = false;
    // a picture pasted into the field (long press, Ctrl+V) goes to the machine: the way where the page may not read the clipboard itself (no HTTPS, no permission)
    field.addEventListener('paste', (e) => { const files = e.clipboardData && e.clipboardData.files; if (files && files.length && x.sendFiles) { e.preventDefault(); a.sheet.done(); x.sendFiles(files); } });
    fw.append(lab, field);
    const acts = el('div', 'cacts');
    acts.append(
      btn('upload', t('rs.js.clip_send'), 'go', () => a.say(t('rs.js.clip_' + x.sendText(field.value)))),
      btn('keyboard', t('rs.js.clip_type'), '', async () => {
        if (!field.value) return a.say(t('rs.js.clip_empty'));
        a.sheet.done();                                                       // the keys must reach the machine's window, not this sheet
        a.say((await x.typeText(field.value)) ? t('rs.js.clip_typed') : t('rs.js.clip_offline'));
      }));
    box.append(fw, acts);
    const send = el('div', 'cacts');
    const tool = (ic, label, run) => { if (run) send.append(btn(ic, t(label), '', () => { a.sheet.done(); run(); })); };
    tool('upload', 'rs.js.l_photo_send', x.pickPhoto);
    tool('copy', 'rs.js.l_image_paste', x.pasteImage);
    tool('folder', 'rs.js.l_file_send', x.pickFiles);
    tool('folder', 'rs.js.l_folder_send', x.pickFolder);
    box.append(send);
    if (x.selection) box.append(btn('copy', t('rs.js.clip_copy_selection'), 'togl', () => { const text = x.selection(); if (text) a.copyText(text); else a.say(t('rs.js.clip_selected_none')); }));
    return box;
  }

  return {
    build() {
      list = el('div');
      const secret = el('div', 'mout'); secret.append(sign('lock', 's'), document.createTextNode(t('rs.js.sm.no_passwords')));
      fold = folded(); fold.hidden = true;          // the field is for a browser that does not let the page read the clipboard: field() brings it
      const box = el('div', 'fm cm'); box.append(headRow(), list, el('hr'), ...directionRow(), ...photoRow(), ...(a.phone?.() ? [] : [secret]), fold);
      a.sheet.setBody(box);
      paint();
    },
    refresh: paint,
    field: () => { if (field) { fold.hidden = false; field.closest('details').open = true; } return field; },
    /** Several lines into a terminal without bracketed paste: the person decides. */
    ask(text, run) { question = { text, run }; paint(); },
  };
}
