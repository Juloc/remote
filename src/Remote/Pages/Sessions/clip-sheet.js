/* =====================================================================
 * The clipboard sheet (both, docs/PLAN-SESSION-UI.md "Clipboard"): the last text the machine copied with "copy to this device"; a field with "send to the machine" (into its clipboard) and "type it" (typed by key);
 * "send photo" and "send file"; for a picture (PC and phone) and for files the machine copied: a preview, "save", "copy to this device", the rows of the files with "save" (clip-incoming.js). It replaces the clipboard chip that lay over the picture. Every action does what it says or says why not.
 * ===================================================================== */
import { el } from './session-core.js';
import { icon } from './sicons.js';
import { topLevel, downloadName } from './clip-incoming.js';
import { fmtSize } from './clip-send.js';
import { tp } from './i18n.js';

const stamp = (d = new Date()) => { const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`; };

/**
 * @param {{t: Function, sheet: object, machineText: () => string, copyToDevice: (text:string) => Promise<boolean>, sendText: (text:string) => string, typeText: (text:string) => Promise<boolean>, pickPhoto: (() => void) | null, pickFiles: () => void, pickFolder?: () => void, pasteImage?: () => void, sendFiles?: (files: FileList) => void, autoPaste?: { on: () => boolean, set: (on: boolean) => void }, labels?: { last: string, none: string }, say: (text:string) => void,
 *   incoming?: ReturnType<import('./clip-incoming.js').createIncoming>}} a  incoming: what the machine copied besides text (a picture, files); a terminal has none
 * sendText returns 'sent' | 'empty' | 'toolong' | 'offline' (the engine's answer).
 */
export function buildClipSheet(a) {
  const t = a.t, labels = { last: 'rs.js.clip_last', none: 'rs.js.clip_none', ...(a.labels || {}) };      // a terminal names its own: the selection, not "copied on the machine"
  const btn = (ic, label, cls = '') => { const b = el('button', 'btn ' + cls); b.type = 'button'; b.append(icon(ic), document.createTextNode(label)); return b; };
  let field = null, box = null, copyBtn = null, inBox = null;
  function paint() {
    const text = a.machineText();
    if (box) { box.textContent = text || t(labels.none); box.classList.toggle('empty', !text); }
    if (copyBtn) copyBtn.disabled = !text;
    paintIncoming();
  }
  /** The picture and the files the machine copied (not text): rebuilt whenever they change. */
  function paintIncoming() {
    const inc = a.incoming;
    if (!inBox || !inc) return;
    inBox.replaceChildren();
    if (inc.image) {
      const g = el('div', 'sg'); g.append(el('p', 'plabel', t('rs.js.clip_image')));
      const img = el('img', 'clipimg'); img.src = inc.imageUrl; img.alt = t('rs.js.clip_image'); img.decoding = 'async';
      const acts = el('div', 'cacts');
      const save = btn('download', t('rs.js.clip_image_save')), copy = btn('copy', t('rs.js.clip_copy_here'));
      save.addEventListener('click', () => inc.saveImage(stamp())); copy.addEventListener('click', () => inc.copyImage());
      acts.append(save, copy); g.append(img, acts); inBox.append(g);
    }
    if (inc.files) {
      const rows = topLevel(inc.files.list);
      const g = el('div', 'sg'); g.append(el('p', 'plabel', t('rs.js.clip_files')));
      const ul = el('ul', 'clipfiles');
      for (const row of rows) {
        const li = el('li'), name = el('span', 'nm', row.dir ? row.name + '/' : row.name);
        const size = el('span', 'sz', row.dir ? `${tp('rs.js.clip_n_files', row.count)}${row.size >= 0 ? ', ' + fmtSize(row.size) : ''}` : fmtSize(row.size));
        const b = btn('download', row.dir ? t('rs.js.clip_save_zip') : t('rs.js.clip_save')); b.disabled = inc.running;
        b.addEventListener('click', () => inc.download(row.path, downloadName(row), downloadName(row)));
        li.append(name, size, b); ul.append(li);
      }
      g.append(ul);
      if (rows.length > 1) {
        const all = btn('download', t('rs.js.clip_save_all')); all.disabled = inc.running;
        all.addEventListener('click', () => inc.download('', t('rs.js.clip_zip_name'), t('rs.js.clip_zip_name')));
        const acts = el('div', 'cacts'); acts.append(all); g.append(acts);
      }
      inBox.append(g);
    }
  }
  function build() {
    const head = el('div', 'sheet-head'); head.append(el('h2', 'sheet-title', t('rs.js.clipboard')));
    const x = el('button', 'btn ghost icon-only'); x.type = 'button'; x.setAttribute('aria-label', t('rs.js.close')); x.append(icon('x')); x.addEventListener('click', () => a.sheet.close()); head.append(x);

    const g1 = el('div', 'sg'); g1.append(el('p', 'plabel', t(labels.last)));
    box = el('div', 'clipbox'); copyBtn = btn('copy', t('rs.js.clip_copy_here'));
    copyBtn.addEventListener('click', async () => { const text = a.machineText(); if (!text) return; a.say((await a.copyToDevice(text)) ? t('rs.js.clip_copied') : t('rs.js.clip_copy_failed')); });
    g1.append(box, copyBtn);
    inBox = el('div', 'sgs');

    const g2 = el('div', 'sg'); g2.append(el('p', 'plabel', t('rs.js.clip_to_machine')));
    const fw = el('div', 'field'), lab = el('label', 'sr-only', t('rs.js.clip_field')); field = el('textarea', 'textarea'); field.id = 'rs-clip-field'; lab.htmlFor = field.id; field.placeholder = t('rs.js.clip_field'); field.spellcheck = false;
    // a picture pasted into the field (long press, Ctrl+V) goes to the machine: the way where the page may not read the clipboard itself (no HTTPS, no permission)
    field.addEventListener('paste', (e) => { const files = e.clipboardData && e.clipboardData.files; if (files && files.length && a.sendFiles) { e.preventDefault(); a.sheet.close(); a.sendFiles(files); } });
    fw.append(lab, field);
    const acts = el('div', 'cacts');
    const send = btn('upload', t('rs.js.clip_send'), 'go'), type = btn('keyboard', t('rs.js.clip_type'));
    send.addEventListener('click', () => { const r = a.sendText(field.value); a.say(t('rs.js.clip_' + r)); });
    type.addEventListener('click', async () => {
      if (!field.value) return a.say(t('rs.js.clip_empty'));
      a.sheet.close();                                                       // the keys must reach the machine's window, not this sheet
      const ok = await a.typeText(field.value);
      a.say(ok ? t('rs.js.clip_typed') : t('rs.js.clip_offline'));
    });
    acts.append(send, type); g2.append(fw, acts);

    const g3 = el('div', 'sg'); g3.append(el('p', 'plabel', t('rs.js.clip_send_what')));
    const acts3 = el('div', 'cacts');
    const file = btn('folder', t('rs.js.l_file_send'));
    file.addEventListener('click', () => { a.sheet.close(); a.pickFiles(); });
    if (a.pickPhoto) {
      const photo = btn('upload', t('rs.js.l_photo_send'));
      photo.addEventListener('click', () => { a.sheet.close(); a.pickPhoto(); });
      acts3.append(photo);
    }
    if (a.pasteImage) {
      const paste = btn('copy', t('rs.js.l_image_paste'));
      paste.addEventListener('click', () => { a.sheet.close(); a.pasteImage(); });
      acts3.append(paste);
    }
    acts3.append(file);
    if (a.pickFolder) {
      const folder = btn('folder', t('rs.js.l_folder_send'));
      folder.addEventListener('click', () => { a.sheet.close(); a.pickFolder(); });
      acts3.append(folder);
    }
    g3.append(acts3);
    if (a.autoPaste) {                                                       // a photo that went to the machine is pasted there at once (kept on this device)
      const sw = el('button', 'btn togl'); sw.type = 'button';
      const label = () => { const on = a.autoPaste.on(); sw.setAttribute('aria-pressed', on ? 'true' : 'false'); sw.replaceChildren(icon(on ? 'check' : 'x'), document.createTextNode(t('rs.js.photo_autopaste') + ': ' + t(on ? 'rs.js.set_on' : 'rs.js.set_off'))); };
      sw.addEventListener('click', () => { a.autoPaste.set(!a.autoPaste.on()); label(); });
      label(); g3.append(sw);
    }

    const body = el('div'); body.append(g1, inBox, g2, g3);
    a.sheet.node.replaceChildren(head, Object.assign(a.sheet.body, {}));
    a.sheet.setBody(body);
    paint();
  }
  return { open() { build(); a.sheet.open(); }, refresh: paint, field: () => field };
}
