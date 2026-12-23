/* =====================================================================
 * The last still of a session for the start page: the picture as it stands, made small (960 px wide, less when it does not fit into 60 kB; a WebP or JPEG) and sent to the server, which keeps it sealed, one per machine
 * (docs/DECISIONS.md). A terminal is drawn from its text (term-still.js), never while it asks for a password. The person switches it off in the settings; the server then says so and nothing more is sent.
 * ===================================================================== */
import { door } from './session-core.js';

export const STILL_WIDTH = 960, NARROWER = [960, 720, 480], STILL_BYTES = 60 * 1000, FIRST_MS = 6000, EVERY_MS = 120_000;

/** The size of the still for a picture of w x h. */
export function stillSize(w, h, max = STILL_WIDTH) {
  if (!(w > 0 && h > 0)) return null;
  const k = Math.min(1, max / w);
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
}

/** The canvas as a small WebP (a JPEG where the browser makes no WebP), lowering the quality until it fits; null when it never does. */
export async function encode(canvas, toBlob = (c, type, q) => new Promise((r) => c.toBlob(r, type, q))) {
  for (const q of [0.72, 0.55, 0.4]) {
    let blob = await toBlob(canvas, 'image/webp', q);
    if (!blob || blob.type !== 'image/webp') blob = await toBlob(canvas, 'image/jpeg', q);
    if (blob && blob.size <= STILL_BYTES) return blob;
  }
  return null;
}

const base64 = async (blob) => {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};

/** @param {{connId: string, frame: () => (HTMLCanvasElement|null), send?: Function}} o  frame(): the picture as one canvas, or null when there is none to show (not connected, hidden). Returns { connected(), stop() }. */
export function createStill({ connId, frame, send = (body) => door('POST', '/api/remote/picture', body) }) {
  let timer = 0, off = false;
  async function take() {
    clearTimeout(timer);
    if (off) return;
    const source = frame();
    if (source && stillSize(source.width, source.height)) {
      // each narrower one is made from the one before: the screen goes on changing meanwhile
      let blob = null, from = source;
      for (const width of NARROWER) {
        const size = stillSize(source.width, source.height, width), small = document.createElement('canvas'); small.width = size.w; small.height = size.h;
        const g = small.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(from, 0, 0, size.w, size.h); from = small;
        blob = await encode(small); if (blob) break;
      }
      if (blob) { const r = await send({ connection: connId, data: await base64(blob) }); if (r.ok && r.data && r.data.kept === false) off = true; }
    }
    if (!off) timer = setTimeout(take, EVERY_MS);
  }
  return { connected() { clearTimeout(timer); if (!off) timer = setTimeout(take, FIRST_MS); }, stop() { clearTimeout(timer); } };
}
