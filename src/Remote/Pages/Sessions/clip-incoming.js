/* =====================================================================
 * What the remote machine copied, as the clipboard sheet offers it to this device (W3, docs/PARITY-0.37.md): a picture (preview, save, copy to this device) or files and folders (name, size, save; a folder or several
 * entries as a ZIP through the download door), a progress line while one downloads, and the offer that waits for this device. Moved from JulOS 0.37 (app.js: renderRemoteItem, downloadRemote, onFileState, retryDevice;
 * clip.js: topLevel, pngFromBytes; clip-sync.js: pendingStep). The state lives in the page, so it outlives a reconnect; what the server held is checked again (see resumed / restarted).
 * The browser parts (a picture's conversion, the download link, the clipboard) are given in, so the decisions run in node: tests/frontend/session/clip-incoming.test.mjs.
 * ===================================================================== */
import { t as text } from './i18n.js';
import { fmtSize, progressText } from './clip-send.js';

/** A copy from the machine that this device could not take at once (no focus, no gesture) waits this long for the next gesture; then it is lost. */
export const PENDING_MAX_MS = 10 * 60 * 1000;

/**
 * The selection of the machine (the list of message 8: { name: path with /, size, dir }) as the rows of the top level: a file, or a folder with all that is in it (also when the machine named only the files and the folder
 * follows from their paths). Per row { name, path, dir, size (sum, -1 when one size is unknown), count (files) }.
 */
export function topLevel(list) {
  const rows = new Map();
  for (const f of list || []) {
    const cut = f.name.indexOf('/'), top = cut < 0 ? f.name : f.name.slice(0, cut);
    let row = rows.get(top);
    if (!row) { row = { name: top, path: top, dir: cut >= 0 || !!f.dir, size: 0, count: 0 }; rows.set(top, row); }
    if (cut >= 0 || f.dir) row.dir = true;
    if (!f.dir) { row.count++; row.size = row.size < 0 || f.size < 0 ? -1 : row.size + f.size; }
  }
  return [...rows.values()];
}

/** The name a download is saved under: a file as itself, a folder as "<name>.zip". */
export const downloadName = (row) => (row.dir ? row.name + '.zip' : row.name);

/**
 * What happens to the waiting content { kind: 'text' | 'image', data, at } (copied on the machine, not yet written to this device). Events:
 * 'gesture' (focus, a press or a key in the session): write it when it is still fresh; it stays until the writing worked; 'copy' (the person copied here), 'newer' (the machine copied something newer), 'end', 'away' (the
 * page lost the focus: the person is elsewhere and may copy there): drop it. Returns { pending, write }: the new state and what is to be written now (or null).
 */
export function pendingStep(pending, event, now) {
  if (!pending) return { pending: null, write: null };
  if (event !== 'gesture') return { pending: null, write: null };
  if (now - pending.at >= PENDING_MAX_MS) return { pending: null, write: null };
  return { pending, write: pending };
}

/**
 * @param {{getClient: () => any, say: (text:string, ms?:number)=>void, progress: (text:string|null, cancel?:{label:string, run:()=>void})=>void, refresh: () => void,
 *   t?: Function, now?: () => number, convert?: (bytes: Uint8Array, format: number) => Promise<Blob>, startDownload?: (token: string, name: string) => void, saveBlob?: (blob: Blob, name: string) => void,
 *   writeImage?: (blob: Blob) => Promise<void>, writeText?: (text: string) => Promise<{ok: boolean}>, objectUrl?: (blob: Blob) => string, revoke?: (url: string) => void, focused?: () => boolean, keep?: (item: {kind:'image', blob:Blob} | {kind:'files', list:object[], batch:number}) => void}} o
 * fresh: a picture arrived: false when it is our own on its way back (clip-order.js). moved: may what waited still be written? 'same' yes, 'new' the device holds something newer, 'unknown' the page may not look.
 * keep: what arrived goes to the clipboard history (clip-wire.js); an empty list of files: the offer of before is gone.
 */
export function createIncoming(o) {
  const t = o.t || text, now = o.now || (() => Date.now());
  const item = { image: null, imageUrl: '', files: null };            // what the machine offers: a picture, or { batch, list }
  let dl = null, newest = 0, pending = null, busy = false;            // dl: the download that runs { batch, label }; newest: the number of the last copy; pending: see pendingStep
  const changed = () => o.refresh();
  let idle = [], queue = Promise.resolve();
  const over = () => { dl = null; const now = idle; idle = []; for (const go of now) go(); };          // the next one may begin

  function clearImage() { if (item.imageUrl && o.revoke) o.revoke(item.imageUrl); item.image = null; item.imageUrl = ''; }
  let timer = null;
  const later = o.later || ((fn, ms) => setTimeout(fn, ms)), unlater = o.unlater || ((id) => clearTimeout(id));
  /** A copy the device refused waits for a gesture, and is dropped by itself after PENDING_MAX_MS (a person who never touches the page again keeps no picture in memory). */
  function setPending(p) {
    if (timer !== null) unlater(timer);
    pending = p;
    timer = p ? later(() => { timer = null; if (pending === p) pending = null; }, PENDING_MAX_MS) : null;
  }
  function drop(event) { setPending(pendingStep(pending, event, now()).pending); }

  /** A picture copied on the machine: format 1 PNG, 2 BMP. The newest copy wins (a picture that is still being converted does not replace a newer one). */
  async function onImage(format, bytes) {
    const seq = ++newest;
    let png;
    try { png = await o.convert(bytes, format); } catch (e) { o.say(t('rs.js.clip_image_unreadable')); return false; }
    if (seq !== newest) return false;
    if (o.fresh && (!(await o.fresh(png)) || seq !== newest)) return false;
    drop('newer'); clearImage();
    o.keep?.({ kind: 'image', blob: png });
    item.files = null; item.image = png; item.imageUrl = o.objectUrl ? o.objectUrl(png) : '';
    changed();
    // the device takes it at once when the browser allows (focus); else it waits for the next gesture and the sheet offers it
    if (o.focused && !o.focused()) { setPending({ kind: 'image', data: png, at: now(), left: true }); o.say(t('rs.js.clip_image_waiting'), 5000); return true; }
    try { await o.writeImage(png); o.say(t('rs.js.clip_image_copied'), 2200); }
    catch { if (seq === newest) { setPending({ kind: 'image', data: png, at: now() }); o.say(t('rs.js.clip_image_waiting'), 5000); } }
    return true;
  }

  /** Files and folders copied on the machine (an empty list: the selection is gone). */
  function onFiles(batch, list) {
    newest++; drop('newer');
    o.keep?.({ kind: 'files', list, batch });
    if (!list.length) { item.files = null; changed(); return; }
    clearImage(); item.files = { batch, list }; changed();
    const rows = topLevel(list), n = list.filter((f) => !f.dir).length;
    const what = rows.length === 1 && !rows[0].dir ? t('rs.js.clip_one_file', { name: rows[0].name }) : rows.length === 1 ? t('rs.js.clip_one_folder', { name: rows[0].name }) : t('rs.js.clip_many_files', { n });
    const one = rows.length === 1 ? rows[0] : null, line = t(o.offer ? 'rs.js.clip_files_copied' : 'rs.js.clip_files_offered', { what });
    if (o.offer) o.offer(line, { label: t('rs.js.clip_save'), run: () => download(one ? one.path : '', one ? one.name : what, one ? downloadName(one) : '') });          // one press saves it
    else o.say(line, 5000);
  }

  /** The text copied on the machine could not be written to this device: it waits for a gesture (the sheet shows it meanwhile). */
  function waitText(data) { drop('newer'); setPending({ kind: 'text', data, at: now(), left: !!o.focused && !o.focused() }); }
  function textArrived() { newest++; drop('newer'); }

  /** A gesture of the person in the session (focus, press, key): writes what waits, once. Returns true when something was written. */
  async function retry() {
    const step = pendingStep(pending, 'gesture', now());
    setPending(step.pending);
    const waiting = step.write;
    if (!waiting || busy) return false;
    busy = true;
    try {
      // something newer may have been copied elsewhere meanwhile: it is never written over
      const moved = o.moved ? await o.moved() : 'same';
      if (pending !== waiting) return false;
      if (moved === 'new' || (moved === 'unknown' && waiting.left)) { setPending(null); return false; }
      let ok = false;
      if (waiting.kind === 'text') ok = !!o.writeText && (await o.writeText(waiting.data)).ok;
      else { try { await o.writeImage(waiting.data); ok = true; } catch { ok = false; } }
      if (ok && pending === waiting) { setPending(null); o.say(t(waiting.kind === 'text' ? 'rs.js.clip_copied' : 'rs.js.clip_image_copied'), 1600); }
      return ok;
    } finally { busy = false; }
  }

  /** The person left the page and may copy elsewhere: what waits is written only when the device still holds what it held (retry). Without a way to look it is dropped. */
  const away = () => { if (o.moved) { if (pending) pending.left = true; } else drop('away'); };
  const copied = () => drop('copy');

  /** Download a row of the list (path of the row; empty = everything as a ZIP). label names it in the progress line. */
  function download(path, label, saveName) {
    const client = o.getClient();
    if (!item.files || !client || !client.requestDownload) return false;
    if (dl) { o.say(t('rs.js.dl_busy'), 2400); return false; }
    const batch = item.files.batch;
    dl = { batch, label, name: saveName || label };
    o.progress(t('rs.js.dl_running', { label }), { label: t('rs.js.send.cancel'), run: () => cancelDownload() });
    changed();
    client.requestDownload(batch, path);
    return true;
  }
  /** A ticket for one file, for another page that pastes it on its computer (clip-files.js): nothing is said here. One after the other, and never beside a download of the person. */
  function ticketFor(path) {
    const mine = queue.then(() => new Promise((give) => {
      const client = o.getClient();
      if (dl || !item.files || !client || !client.requestDownload) { give(null); return; }
      dl = { batch: item.files.batch, quiet: give };
      client.requestDownload(dl.batch, path);
    }));
    queue = mine.then(() => (dl && dl.quiet ? new Promise((go) => idle.push(go)) : null));
    return mine;
  }
  function cancelDownload() {
    const d = dl; if (!d || d.quiet) return;
    dl = null; o.progress(null); changed();
    const client = o.getClient(); if (client && client.cancelDownload) client.cancelDownload(d.batch);
    o.say(t('rs.js.dl_cancelled'), 2400);
  }
  /** The state of the download from the server (message 9): ready (the text is the ticket the browser collects), running, done, failed. */
  function onState(st) {
    if (!dl || st.batch !== dl.batch) return;
    if (dl.quiet) { dl.quiet(st.state === 'ready' ? st.text : null); if (st.state === 'done' || st.state === 'failed') over(); return; }
    const label = dl.label;
    if (st.state === 'ready') { o.startDownload(st.text, dl.name); o.progress(t('rs.js.dl_running', { label }), { label: t('rs.js.send.cancel'), run: () => cancelDownload() }); }
    else if (st.state === 'running') o.progress(t('rs.js.dl_progress', { label, progress: progressText(st.done, st.total) }), { label: t('rs.js.send.cancel'), run: () => cancelDownload() });
    else if (st.state === 'done') { dl = null; o.progress(null); changed(); o.say(t('rs.js.dl_done', { label, size: fmtSize(st.done) }), 4200); }
    else { dl = null; o.progress(null); changed(); o.say(st.text || t('rs.js.dl_failed'), 4200); }
  }

  function saveImage(stamp) { if (item.image && o.saveBlob) o.saveBlob(item.image, t('rs.js.clip_image_file') + '-' + stamp + '.png'); }
  async function copyImage() {
    if (!item.image) return false;
    try { await o.writeImage(item.image); o.say(t('rs.js.clip_image_copied'), 2200); return true; }
    catch (e) { o.say((e && e.message) || t('rs.js.clip_image_copy_failed'), 3600); return false; }
  }

  /**
   * The connection came back (state 3 after a break). resumed: the same session on the server, so its list of files is still valid (the batch number holds) and what waits for this device is still offered, said in one line;
   * a new session: the list of the old one is gone, and the line says so. A download that ran is over either way.
   */
  function reconnected(resumed) {
    if (dl) { if (dl.quiet) dl.quiet(null); else o.progress(null); over(); }
    if (!resumed) o.keep?.({ kind: 'files', list: [] });
    const hadFiles = !!item.files, hadWaiting = !!pending && pendingStep(pending, 'gesture', now()).write;
    if (!resumed && hadFiles) { item.files = null; changed(); o.say(t('rs.js.clip_offer_lost'), 6000); return 'lost'; }
    if (!resumed && !hadWaiting) return 'none';
    if (hadWaiting) { o.say(t('rs.js.clip_offer_again'), 6000); return 'again'; }
    if (hadFiles) { o.say(t('rs.js.clip_offer_still'), 6000); return 'still'; }
    return 'none';
  }

  return {
    get image() { return item.image; }, get imageUrl() { return item.imageUrl; }, get files() { return item.files; }, get running() { return !!dl && !dl.quiet; },
    get pending() { return pending; },
    /** The page goes away: the picture's object URL is let go and nothing waits any more. */
    dispose() { setPending(null); clearImage(); item.files = null; },
    onImage, onFiles, onState, ticketFor, textArrived, waitText, retry, away, copied, download, cancelDownload, saveImage, copyImage, reconnected,
  };
}
