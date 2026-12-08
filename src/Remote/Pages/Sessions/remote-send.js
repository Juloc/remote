/* =====================================================================
 * Files and photos to the clipboard of the remote machine (RDP, VNC): the moved sending of JulOS (app.js, sendToRemote and sendImage) over the engine's sendTransfer. A file, several files or a folder go as they
 * are (the machine offers them to paste); a single picture goes as a BMP. One transfer at a time, with a bar that shows the progress and can cancel. The limits are those the server names when the session opens
 * (client.limits); the server checks everything again.
 * ===================================================================== */
import { t } from './i18n.js';
import { el } from './session-core.js';
import { LIMITS, bmpFromImage, itemsFromFiles, planSend, progressText } from './clip-send.js';

/** @param {{root: HTMLElement, getClient: () => any, say: (text:string)=>void}} o */
export function createSender(o) {
  const bar = el('div', 'rs-xfer'); bar.hidden = true; bar.setAttribute('role', 'status');
  const label = el('span', 'rs-xfer-text'), cancel = el('button', 'rs-btn', t('rs.js.send.cancel')); cancel.type = 'button';
  bar.append(label, cancel); o.root.append(bar);
  let abort = null;
  cancel.addEventListener('click', () => { if (abort) abort.abort(); });
  const show = (text) => { bar.hidden = false; label.textContent = text; };
  const hide = () => { bar.hidden = true; abort = null; };

  async function send(list) {
    const client = o.getClient();
    if (!client || !client.connected) { o.say(t('rs.js.send.not_connected')); return false; }
    if (abort) { o.say(t('rs.js.send.busy')); return false; }
    // files (File) or entries { path, file | dir } of a folder (clip-send.js)
    const items = (list || []).map((f) => (f && (f.file || f.dir) ? f : f && f.size !== undefined ? { path: f.webkitRelativePath || f.name, file: f } : null)).filter(Boolean);
    if (!items.length) return false;
    if (items.length === 1 && items[0].file && /^image\//.test(items[0].file.type) && !items[0].path.includes('/')) return sendImage(client, items[0].file);
    const plan = planSend(items, client.limits || LIMITS);
    if (!plan.ok) { if (plan.error) o.say(plan.error); return false; }
    const ctl = abort = new AbortController();
    const many = plan.list.length > 1, folder = plan.list.some((i) => i.path.includes('/') || i.kind === 3);
    let before = 0;
    try {
      for (let i = 0; i < plan.list.length; i++) {
        const it = plan.list[i], size = it.file ? it.file.size : 0, tag = many ? ` (${i + 1}/${plan.list.length})` : '';
        show(`${it.path}${tag}`);
        const r = await client.sendTransfer(it.kind, it.file, it.path, i, plan.list.length, (done) => show(`${it.path}${tag} · ${progressText(before + done, plan.total)}`), ctl.signal);
        if (ctl.signal.aborted) return false;
        if (r.code !== 0) { o.say(r.text || t('rs.js.send.failed')); return false; }
        before += size;
      }
    } catch (e) { if (!ctl.signal.aborted) o.say(t('rs.js.send.error', { msg: e.message })); return false; }
    finally { hide(); }
    o.say(folder ? t('rs.js.send.sent_folder') : many ? t('rs.js.send.sent_files') : t('rs.js.send.sent_file'));
    return true;
  }

  async function sendImage(client, file) {
    if (file.size > LIMITS.imageBytes) { o.say(t('rs.js.send.image_too_big', { mb: LIMITS.imageBytes / 1048576 })); return false; }
    const ctl = abort = new AbortController();
    try {
      show(t('rs.js.send.image_converting'));
      const { blob } = await bmpFromImage(file);
      const r = await client.sendTransfer(1, blob, '', 0, 1, (d, tot) => show(t('rs.js.send.image_sending', { p: Math.round(100 * d / tot) })), ctl.signal);
      if (ctl.signal.aborted) return false;
      if (r.code !== 0) { o.say(r.text || t('rs.js.send.failed')); return false; }
    } catch (e) { if (!ctl.signal.aborted) o.say(t('rs.js.send.error', { msg: e.message })); return false; }
    finally { hide(); }
    o.say(t('rs.js.send.sent_file'));
    return true;
  }

  /** The file dialog of the device; accept 'image/*' makes it the photo picker of a phone. */
  function pick({ accept = '', multiple = true } = {}) {
    const input = el('input'); input.type = 'file'; input.multiple = multiple; if (accept) input.accept = accept;
    input.hidden = true; document.body.append(input);
    input.addEventListener('change', () => { const files = itemsFromFiles(input.files); input.remove(); send(files); });
    input.addEventListener('cancel', () => input.remove());
    input.click();
  }
  return { send, sendFiles: (files) => send(itemsFromFiles(files)), pickFiles: () => pick(), pickPhoto: () => pick({ accept: 'image/*', multiple: false }), busy: () => !!abort };
}
