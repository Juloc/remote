/* =====================================================================
 * The browser's own parts of the files and pictures of the clipboard sheet (clip-incoming.js decides, this touches the page): a picture of the machine as PNG, a download through the download door, a file saved from memory, a
 * picture written to the clipboard of this device. Moved from JulOS 0.37 (clip.js, app.js copyImageToLocal). No state; not run in node.
 * ===================================================================== */
import { t } from './i18n.js';
import { pictureSig } from './clip-order.js';

/** A picture above this many pixels is not decoded (40 megapixels: about 160 MB of canvas). */
export const MAX_PIXELS = 40 * 1000 * 1000;

/** The width and height of a BMP from its header (BITMAPINFOHEADER at 14, or the old core header), or null when it is not one. */
export function bmpSize(bytes) {
  if (!bytes || bytes.length < 26 || bytes[0] !== 0x42 || bytes[1] !== 0x4d) return null;
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const head = v.getUint32(14, true);
  if (head === 12) return { width: v.getUint16(18, true), height: v.getUint16(20, true) };
  if (head < 40 || bytes.length < 26) return null;
  return { width: Math.abs(v.getInt32(18, true)), height: Math.abs(v.getInt32(22, true)) };
}

/** The bytes of a picture the machine copied (format 1 PNG, 2 BMP) as a PNG blob. */
export async function pngFromBytes(bytes, format) {
  if (format === 1) return new Blob([bytes], { type: 'image/png' });
  const size = bmpSize(bytes);
  if (!size || size.width * size.height > MAX_PIXELS) throw new Error(t('rs.js.clip_image_unreadable'));      // read from the header first: a picture of a huge size is never decoded
  const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/bmp' }));
  const canvas = document.createElement('canvas'); canvas.width = bmp.width; canvas.height = bmp.height;
  canvas.getContext('2d').drawImage(bmp, 0, 0);
  if (bmp.close) bmp.close();
  const png = await new Promise((r) => canvas.toBlob(r, 'image/png'));
  if (!png) throw new Error(t('rs.js.clip_image_unreadable'));
  return png;
}

/** Saves a blob under a name: a link with download works on a phone too. */
export function saveBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = name; a.style.display = 'none';
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

/** Collects a prepared download of the machine: the browser asks the door itself with the ticket (its download manager, no memory of the page). */
export function startDownload(ticket, name = '') {
  const a = document.createElement('a'); a.href = '/api/remote/clip/' + encodeURIComponent(ticket); a.download = name; a.style.display = 'none';
  document.body.append(a); a.click(); a.remove();
}

/** A picture into the clipboard of this device (needs HTTPS and the page's focus; else it throws with the reason in words). */
export async function writeImage(blob) {
  if (!(navigator.clipboard && navigator.clipboard.write && window.ClipboardItem)) throw new Error(t('rs.js.clip_image_copy_not_possible'));
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
}

/** A picture as PNG: the only kind the device's clipboard takes. */
export async function asPng(blob) {
  if (blob.type === 'image/png') return blob;
  return draw(blob, MAX_PIXELS);
}

/** A small PNG of a picture for the list of the history, or null. */
export async function thumbnail(blob, side = 116) {
  try { return await draw(blob, side * side, side); } catch { return null; }
}

async function draw(blob, pixels, side = 0) {
  const bmp = await createImageBitmap(blob);
  if (!side && bmp.width * bmp.height > pixels) throw new Error(t('rs.js.clip_image_unreadable'));
  const k = side ? Math.min(1, side / Math.max(bmp.width, bmp.height)) : 1;
  const canvas = document.createElement('canvas'); canvas.width = Math.max(1, Math.round(bmp.width * k)); canvas.height = Math.max(1, Math.round(bmp.height * k));
  canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height);
  if (bmp.close) bmp.close();
  const png = await new Promise((r) => canvas.toBlob(r, 'image/png'));
  if (!png) throw new Error(t('rs.js.clip_image_unreadable'));
  return png;
}

const known = new WeakMap();
/** The signature of a picture (clip-order.js): 16 x 16 samples on white. null when it cannot be read or is too large to look at. */
export async function signatureOf(blob) {
  if (known.has(blob)) return known.get(blob);
  let sig = null;
  try {
    const size = blob.type === 'image/bmp' ? bmpSize(new Uint8Array(await blob.slice(0, 26).arrayBuffer())) : null;
    if (size && size.width * size.height > MAX_PIXELS) return null;
    const bmp = await createImageBitmap(blob);
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 16;
    const g = canvas.getContext('2d', { willReadFrequently: true });
    g.fillStyle = '#fff'; g.fillRect(0, 0, 16, 16); g.imageSmoothingQuality = 'high'; g.drawImage(bmp, 0, 0, 16, 16);
    const px = g.getImageData(0, 0, 16, 16).data;
    sig = pictureSig(bmp.width, bmp.height, px.filter((_, i) => i % 4 !== 3));
    if (bmp.close) bmp.close();
  } catch { return null; }
  known.set(blob, sig);
  return sig;
}

/** What this device's clipboard holds now, only when the browser lets the page read it without asking: { sig }, or null when it is not known. */
export async function deviceNow(textSig, nav = navigator) {
  try {
    if ((await nav.permissions.query({ name: 'clipboard-read' })).state !== 'granted') return null;
    const items = await nav.clipboard.read();
    for (const item of items) if (item.types.includes('text/plain')) { const text = await (await item.getType('text/plain')).text(); if (text) return { sig: textSig(text) }; }
    for (const item of items) { const type = item.types.find((x) => x.startsWith('image/')); if (type) return { sig: await signatureOf(await item.getType(type)) }; }
    return items.length ? null : { sig: null };
  } catch { return null; }
}
