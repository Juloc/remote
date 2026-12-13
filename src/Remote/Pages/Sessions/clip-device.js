/* =====================================================================
 * The browser's own parts of the files and pictures of the clipboard sheet (clip-incoming.js decides, this touches the page): a picture of the machine as PNG, a download through the download door, a file saved from memory, a
 * picture written to the clipboard of this device. Moved from JulOS 0.37 (clip.js, app.js copyImageToLocal). No state; not run in node.
 * ===================================================================== */
import { t } from './i18n.js';

/** The bytes of a picture the machine copied (format 1 PNG, 2 BMP) as a PNG blob. */
export async function pngFromBytes(bytes, format) {
  if (format === 1) return new Blob([bytes], { type: 'image/png' });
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
