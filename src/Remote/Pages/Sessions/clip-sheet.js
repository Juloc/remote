/* =====================================================================
 * The panel "Zwischenablage" in the side panel of both session pages (docs/DECISIONS.md 38 and 39): the pinned texts, the history of what was copied on every server, and folded below the field to type or send text
 * and the buttons that send pictures and files. A press on an entry pastes it (clip-wire.js). Texts only as textContent (SEC-05).
 * ===================================================================== */
import { el } from './session-core.js';
import { icon } from './sicons.js';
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
  let list = null, field = null, question = null, menu = '';          // menu: the key of the entry whose actions are open
  const btn = (ic, label, cls = '', run) => { const b = el('button', 'btn ' + cls); b.type = 'button'; b.append(icon(ic), document.createTextNode(label)); if (run) b.addEventListener('click', run); return b; };
  const iconBtn = (ic, label, run) => { const b = el('button', 'btn ghost icon-only clip-ib'); b.type = 'button'; b.title = label; b.setAttribute('aria-label', label); b.append(icon(ic)); b.addEventListener('click', run); return b; };

  const urlOf = (id, blob) => { if (!urls.has(id)) urls.set(id, URL.createObjectURL(blob)); return urls.get(id); };
  function dropUrls(keep) { for (const [id, url] of urls) if (!keep.has(id)) { URL.revokeObjectURL(url); urls.delete(id); } }

  const source = (e) => (!e.from ? t('rs.js.clip_all_devices') : e.from.kind === 'device' || !e.from.name ? t('rs.js.clip_from_device') : t('rs.js.clip_from', { name: e.from.name }));

  /** One entry: the large button pastes, the small ones pin or take off; "more", a long press or a right click shows the actions. */
  function row(key, entry, { pinned = false, actions, buttons }) {
    const wrap = el('li', 'clip-row' + (entry.gone ? ' gone' : ''));
    const line = el('div', 'clip');
    const go = el('button', 'clip-go'); go.type = 'button';
    const words = el('span', 'clip-words');
    if (entry.kind === 'image') {
      const shown = entry.preview || entry.blob;
      if (shown) { const img = el('img', 'clip-im'); img.src = urlOf(entry.id, shown); img.alt = ''; go.append(img); }
      words.append(el('b', 'clip-name', entry.name || t('rs.js.clip_picture')));
    } else if (entry.kind === 'files') {
      const box = el('span', 'clip-fi'); box.append(icon('file')); go.append(box);
      words.append(el('b', 'clip-name', entry.name));
    } else {
      const code = el('code', '', entry.text === null ? t('rs.js.clip_unreadable') : entry.text.slice(0, 300));
      if (entry.text !== null) code.title = entry.text.slice(0, 2000);
      words.append(code);
    }
    words.append(el('span', 'clip-sub', source(pinned ? {} : entry)));
    go.append(words);
    go.disabled = entry.kind === 'text' && entry.text === null;
    go.addEventListener('click', async () => {
      const p = await a.insert(entry);
      if (p && p.do !== 'none' && p.do !== 'ask') a.sheet.done();
    });
    const toggle = () => { menu = menu === key ? '' : key; paint(); };
    line.append(go, ...buttons);
    if (actions.length) {
      const more = iconBtn('more', t('rs.js.clip_more'), toggle); more.setAttribute('aria-expanded', String(menu === key)); line.append(more);
      line.addEventListener('contextmenu', (ev) => { ev.preventDefault(); toggle(); });
    }
    wrap.append(line);
    if (menu === key) {
      const acts = el('div', 'clip-menu');
      for (const x of actions) acts.append(x);
      wrap.append(acts);
    }
    return wrap;
  }

  function fileRows(entry) {
    const rows = entry.here && !entry.gone ? a.files?.rows(entry.ref) : null;
    if (!rows) return [el('p', 'clip-hint', t('rs.js.clip_none_gone'))];
    const out = rows.map((r) => { const b = btn('download', `${r.dir ? r.name + '/' : r.name}${r.size >= 0 ? ' (' + fmtSize(r.size) + ')' : ''}`, 'clip-file', () => a.files.download(r.path, downloadName(r), downloadName(r))); b.disabled = a.files.busy(); return b; });
    if (rows.length > 1) { const all = btn('download', t('rs.js.clip_save_all'), 'clip-file', () => a.files.download('', t('rs.js.clip_zip_name'), t('rs.js.clip_zip_name'))); all.disabled = a.files.busy(); out.push(all); }
    return out;
  }

  function historyRow(e) {
    const actions = [];
    if (e.kind === 'text') actions.push(btn('copy', t('rs.js.clip_copy_here'), '', () => a.copyText(e.text)));
    if (e.kind === 'image' && e.blob) {
      actions.push(btn('copy', t('rs.js.clip_copy_here'), '', () => a.copyImage(e.blob)));
      actions.push(btn('download', t('rs.js.clip_save'), '', () => a.saveBlob(e.blob, e.name || pasteName(new Date(e.at)))));
    }
    if (e.kind === 'files') actions.push(...fileRows(e));
    actions.push(btn('x', t('rs.js.clip_remove'), '', () => { menu = ''; a.history.remove(e.id); }));
    const buttons = [];
    if (e.kind === 'text') {
      const has = a.pins.list().some((p) => p.text === e.text.trim());
      const pin = iconBtn('bookmark', t(has ? 'rs.js.clip_pinned_already' : 'rs.js.clip_pin'), async () => {
        const r = await a.pins.add(e.text);
        a.say(r.ok ? t('rs.js.clip_pin_done') : pinFailed(r.code));
      });
      pin.disabled = has; buttons.push(pin);
    }
    return row('h' + e.id, e, { actions, buttons });
  }

  const pinFailed = (code) => t(code === 'pins.full' ? 'rs.err.pins.full' : code === 'too_long' ? 'rs.js.clip_pin_long' : 'rs.js.clip_pin_failed');

  function pinRow(p) {
    const off = iconBtn('x', t('rs.js.clip_unpin'), async () => { const r = await a.pins.remove(p.id); if (!r.ok) a.say(pinFailed(r.code)); });
    off.disabled = !!p.pending;
    const actions = p.text === null ? [] : [btn('copy', t('rs.js.clip_copy_here'), '', () => a.copyText(p.text))];
    return row('p' + p.id, { id: p.id, kind: 'text', text: p.text }, { pinned: true, actions, buttons: [off] });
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

  /** The lists (not the folded part: its field keeps what was typed). */
  function paint() {
    if (!list) return;
    const entries = a.history.list(), pins = a.pins.list(), nodes = [];
    dropUrls(new Set(entries.map((e) => e.id)));
    if (question) nodes.push(questionBox());
    if (pins.length) { const ul = el('ul', 'clip-list'); ul.append(...pins.map(pinRow)); nodes.push(el('h3', 'clip-head', t('rs.js.clip_pins')), ul); }
    nodes.push(el('h3', 'clip-head', t('rs.js.clip_history')));
    if (entries.length) { const ul = el('ul', 'clip-list'); ul.append(...entries.map(historyRow)); nodes.push(ul); }
    else nodes.push(el('p', 'clip-hint', t('rs.js.clip_history_empty')));
    nodes.push(el('p', 'clip-hint clip-note', t('rs.js.clip_hint')));
    if (entries.length) nodes.push(btn('x', t('rs.js.clip_clear'), 'ghost sm clip-clear', () => { menu = ''; a.history.clear(); }));
    list.replaceChildren(...nodes);
  }

  /** A photo that went to the machine is pasted there at once (kept on this device). */
  function autoSwitch() {
    const x = a.tools;
    if (!x.autoPaste) return [];
    const sw = el('button', 'btn togl'); sw.type = 'button';
    const label = () => { const on = x.autoPaste.on(); sw.setAttribute('aria-pressed', on ? 'true' : 'false'); sw.replaceChildren(icon(on ? 'check' : 'x'), document.createTextNode(t('rs.js.photo_autopaste') + ': ' + t(on ? 'rs.js.set_on' : 'rs.js.set_off'))); };
    sw.addEventListener('click', () => { x.autoPaste.set(!x.autoPaste.on()); label(); });
    label();
    return [sw];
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
      a.sheet.setBody(list, ...autoSwitch(), folded(), el('p', 'clip-secret', t('rs.js.sm.no_passwords')));
      paint();
    },
    refresh: paint,
    field: () => { if (field) field.closest('details').open = true; return field; },
    /** Several lines into a terminal without bracketed paste: the person decides. */
    ask(text, run) { question = { text, run }; paint(); },
  };
}
