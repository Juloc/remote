/* =====================================================================
 * The clipboard sheet (both, docs/PLAN-SESSION-UI.md "Clipboard"): the last text the machine copied with "copy to this device"; a field with "send to the machine" (into its clipboard) and "type it" (typed by key);
 * "send photo" and "send file". It replaces the clipboard chip that lay over the picture. Every action does what it says or says why not.
 * ===================================================================== */
import { el } from './session-core.js';
import { icon } from './sicons.js';

/**
 * @param {{t: Function, sheet: object, machineText: () => string, copyToDevice: (text:string) => Promise<boolean>, sendText: (text:string) => string, typeText: (text:string) => Promise<boolean>, pickPhoto: (() => void) | null, pickFiles: () => void, labels?: { last: string, none: string }, say: (text:string) => void}} a
 * sendText returns 'sent' | 'empty' | 'toolong' | 'offline' (the engine's answer).
 */
export function buildClipSheet(a) {
  const t = a.t, labels = { last: 'rs.js.clip_last', none: 'rs.js.clip_none', ...(a.labels || {}) };      // a terminal names its own: the selection, not "copied on the machine"
  const btn = (ic, label, cls = '') => { const b = el('button', 'btn ' + cls); b.type = 'button'; b.append(icon(ic), document.createTextNode(label)); return b; };
  let field = null, box = null, copyBtn = null;
  function paint() {
    const text = a.machineText();
    if (box) { box.textContent = text || t(labels.none); box.classList.toggle('empty', !text); }
    if (copyBtn) copyBtn.disabled = !text;
  }
  function build() {
    const head = el('div', 'sheet-head'); head.append(el('h2', 'sheet-title', t('rs.js.clipboard')));
    const x = el('button', 'btn ghost icon-only'); x.type = 'button'; x.setAttribute('aria-label', t('rs.js.close')); x.append(icon('x')); x.addEventListener('click', () => a.sheet.close()); head.append(x);

    const g1 = el('div', 'sg'); g1.append(el('p', 'plabel', t(labels.last)));
    box = el('div', 'clipbox'); copyBtn = btn('copy', t('rs.js.clip_copy_here'));
    copyBtn.addEventListener('click', async () => { const text = a.machineText(); if (!text) return; a.say((await a.copyToDevice(text)) ? t('rs.js.clip_copied') : t('rs.js.clip_copy_failed')); });
    g1.append(box, copyBtn);

    const g2 = el('div', 'sg'); g2.append(el('p', 'plabel', t('rs.js.clip_to_machine')));
    const fw = el('div', 'field'), lab = el('label', 'sr-only', t('rs.js.clip_field')); field = el('textarea', 'textarea'); field.id = 'rs-clip-field'; lab.htmlFor = field.id; field.placeholder = t('rs.js.clip_field'); field.spellcheck = false;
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
    acts3.append(file); g3.append(acts3);

    const body = el('div'); body.append(g1, g2, g3);
    a.sheet.node.replaceChildren(head, Object.assign(a.sheet.body, {}));
    a.sheet.setBody(body);
    paint();
  }
  return { open() { build(); a.sheet.open(); }, refresh: paint, field: () => field };
}
