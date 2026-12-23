/* =====================================================================
 * Files and photos to the clipboard of the remote machine (RDP, VNC): the moved sending of JulOS (app.js, sendToRemote and sendImage) over the engine's sendTransfer. A file, several files or a folder go as they
 * are (the machine offers them to paste); a single picture goes as a BMP. One transfer at a time, with a bar that shows the progress and can cancel. The limits are those the server names when the session opens
 * (client.limits); the server checks everything again.
 * ===================================================================== */
import { t } from './i18n.js';
import { el } from './session-core.js';
import { LIMITS, bmpFromImage, itemsFromFiles, planSend, progressText } from './clip-send.js';
import { afterImage, canReadImage, imageFromClipboardItems } from './photo-paste.js';

/** @param {{getClient: () => any, say: (text:string)=>void, autoPaste?: () => boolean, pasteKey?: () => Promise<void> | void, progress: (text:string|null, cancel?: {label:string, run:()=>void}) => void, sent?: (file: File) => void}} o  sent: a picture of this device went to the machine */
export function createSender(o) {
  // goes: what is about to go to the machine's clipboard ({ files } or { picture }); lost: it did not arrive (clip-order.js)
  let abort = null;
  // the progress is shown in the message line of the top band (nothing lies over the picture): o.progress(text, cancel) while it lasts, o.progress(null) when it is over
  const show = (text, share = null) => o.progress(text, { label: t('rs.js.send.cancel'), run: () => { if (abort) abort.abort(); } }, share);
  const hide = () => { o.progress(null); abort = null; };

  /** quiet: the picture comes from the history itself and is not told again; pasteAfter: the person pressed Ctrl+V, so the machine pastes once it has them. */
  async function send(list, { quiet = false, pasteAfter = false } = {}) {
    const client = o.getClient();
    if (!client || !client.connected) { o.say(t('rs.js.send.not_connected')); return false; }
    if (abort) { o.say(t('rs.js.send.busy')); return false; }
    // files (File) or entries { path, file | dir } of a folder (clip-send.js)
    const items = (list || []).map((f) => (f && (f.file || f.dir) ? f : f && f.size !== undefined ? { path: f.webkitRelativePath || f.name, file: f } : null)).filter(Boolean);
    if (!items.length) return false;
    if (items.length === 1 && items[0].file && /^image\//.test(items[0].file.type) && !items[0].path.includes('/')) return sendImage(client, items[0].file, quiet, pasteAfter);
    const plan = planSend(items, client.limits || LIMITS);
    if (!plan.ok) { if (plan.error) o.say(plan.error); return false; }
    const ctl = abort = new AbortController();
    const many = plan.list.length > 1, folder = plan.list.some((i) => i.path.includes('/') || i.kind === 3);
    const began = Date.now();
    let before = 0, there = false, zipped = false;
    try {
      await o.goes?.({ files: plan.list });
      for (let i = 0; i < plan.list.length; i++) {
        const it = plan.list[i], size = it.file ? it.file.size : 0, tag = many ? ` (${i + 1}/${plan.list.length})` : '';
        show(`${it.path}${tag}`);
        const r = await client.sendTransfer(it.kind, it.file, it.path, i, plan.list.length, (done) => show(`${it.path}${tag} · ${progressText(before + done, plan.total)}`, plan.total ? (before + done) / plan.total : null), ctl.signal);
        if (ctl.signal.aborted) return false;
        if (r.code !== 0) { o.say(r.text || t('rs.js.send.failed')); return false; }
        before += size; zipped = r.text === 'zipped';
      }
      there = true;
    } catch (e) { if (!ctl.signal.aborted) o.say(t('rs.js.send.error', { msg: e.message })); return false; }
    finally { hide(); if (!there) o.lost?.(); }
    if (pasteAfter && o.pasteKey) { await o.pasteKey(began, true); if (zipped) o.say(t('rs.js.send.sent_zipped'), 5000); return true; }
    o.say(zipped ? t('rs.js.send.sent_zipped') : folder ? t('rs.js.send.sent_folder') : many ? t('rs.js.send.sent_files') : t('rs.js.send.sent_file'));
    return true;
  }

  async function sendImage(client, file, quiet, pasteAfter) {
    if (file.size > LIMITS.imageBytes) { o.say(t('rs.js.send.image_too_big', { mb: LIMITS.imageBytes / 1048576 })); return false; }
    const ctl = abort = new AbortController(), began = Date.now();
    let there = false;
    try {
      show(t('rs.js.send.image_converting'));
      await o.goes?.({ picture: file });
      const { blob } = await bmpFromImage(file);
      const r = await client.sendTransfer(1, blob, '', 0, 1, (d, tot) => show(t('rs.js.send.image_sending', { p: Math.round(100 * d / tot) }), tot ? d / tot : null), ctl.signal);
      if (ctl.signal.aborted) return false;
      if (r.code !== 0) { o.say(r.text || t('rs.js.send.failed')); return false; }
      there = true;
    } catch (e) { if (!ctl.signal.aborted) o.say(t('rs.js.send.error', { msg: e.message })); return false; }
    finally { hide(); if (!there) o.lost?.(); }
    if (!quiet) o.sent?.(file);
    // the picture is in the machine's clipboard: pasted there at once (the switch, as in 0.37), or left for the person
    if (o.pasteKey && (pasteAfter || afterImage(o.autoPaste ? o.autoPaste() : true) === 'paste')) { await o.pasteKey(began, pasteAfter); o.say(t('rs.js.send.image_pasted')); }
    else o.say(t('rs.js.send.image_in_clipboard'), 3500);
    return true;
  }

  /**
   * The key "paste image": the picture the device's clipboard holds goes to the machine (copy a picture, then press). Returns 'sent', 'none' (nothing there, the gallery opens) or 'fallback' (no secure page or no permission: the caller opens the paste field).
   */
  async function pasteImage(nav = globalThis.navigator) {
    if (!canReadImage(globalThis.window, nav)) { o.say(t('rs.js.send.paste_no_https'), 3200); return 'fallback'; }
    let found;
    try { found = await imageFromClipboardItems(await nav.clipboard.read()); }
    catch { o.say(t('rs.js.send.paste_not_allowed'), 3200); return 'fallback'; }
    if (!found) { o.say(t('rs.js.send.paste_no_image'), 3200); pick({ accept: 'image/*', multiple: false }); return 'none'; }
    await send([{ path: 'clipboard', file: new File([found.blob], 'clipboard', { type: found.type }) }]);
    return 'sent';
  }

  /** The file dialog of the device; accept 'image/*' makes it the photo picker of a phone, folder makes it a folder picker (webkitdirectory: every file comes with its path inside the folder). */
  function pick({ accept = '', multiple = true, folder = false } = {}) {
    if (folder && !canPickFolder()) { o.say(t('rs.js.send.no_folder_picker')); return; }
    const input = el('input'); input.type = 'file'; input.multiple = multiple; if (accept) input.accept = accept;
    if (folder) input.webkitdirectory = true;
    input.hidden = true; document.body.append(input);
    input.addEventListener('change', () => {
      const files = itemsFromFiles(input.files); input.remove();
      // a browser that ignores webkitdirectory gives plain files: they go as they are, and the person is told they lost their folder
      if (folder && files.length && !files.some((f) => f.path.includes('/'))) o.say(t('rs.js.send.folder_flat'), 4000);
      if (folder && !files.length) o.say(t('rs.js.send.folder_empty'));
      send(files);
    });
    input.addEventListener('cancel', () => input.remove());
    input.click();
  }
  /** Whether this browser can pick a folder (Chrome, Edge, Firefox, Safari; on a phone where the system allows it). */
  const canPickFolder = () => typeof HTMLInputElement !== 'undefined' && 'webkitdirectory' in HTMLInputElement.prototype;
  return { send, sendFiles: (files, how) => send(itemsFromFiles(files), how), pickFiles: () => pick(), pickPhoto: () => pick({ accept: 'image/*', multiple: false }), pickFolder: () => pick({ folder: true }), canPickFolder, pasteImage, busy: () => !!abort };
}
