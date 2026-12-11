/* =====================================================================
 * The pointer of the remote machine, read for the keyboard of a phone: is it the text pointer (I-beam)? Then a tap landed in a text field and the keyboard of the device may open.
 * Moved from JulOS (app.js cursorInfo 587, watchForTextField 2227): pointer images are often 32 x 32 with a wide margin, so only the box around the visible pixels counts; an I-beam is narrow
 * and tall with its hot spot in the middle, an arrow or a hand has it at the corner. Tests: tests/frontend/session/cursor-info.test.mjs.
 * ===================================================================== */

export function cursorInfo(canvas, hx, hy) {
  const w = canvas.width, h = canvas.height;
  let x0 = 0, y0 = 0, bw = w, bh = h;
  try {
    const d = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h).data;
    let minX = w, minY = h, maxX = -1, maxY = -1;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > 40) { if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; }
    if (maxX >= 0) { x0 = minX; y0 = minY; bw = maxX - minX + 1; bh = maxY - minY + 1; }
  } catch { /* pixels not readable: take the whole image */ }
  const rx = (hx - x0) / Math.max(1, bw), ry = (hy - y0) / Math.max(1, bh);
  const ibeam = bw >= 2 && bh >= 10 && bw / bh <= 0.65 && rx >= 0.2 && rx <= 0.8 && ry >= 0.2 && ry <= 0.8;
  return { w, h, bw, bh, hx, hy, ibeam, sig: `${w}x${h}:${bw}x${bh}@${hx},${hy}` };
}

/**
 * The shape of the pointer arrives after the move; some programs (Electron) send the I-beam only after about a second. So after a tap: look every 100 ms for up to 1.6 s.
 * isIbeam(), active() (still connected and no keyboard open), open() the keyboard. Returns a cancel function. now/later are injectable for the test.
 */
export function watchForTextField({ isIbeam, active, open, now = Date.now, later = setTimeout, limit = 1600 }) {
  const t0 = now(); let stopped = false;
  const poll = () => {
    if (stopped || !active() || now() - t0 > limit) return;
    if (isIbeam()) { open(); return; }
    later(poll, 100);
  };
  later(poll, 120);
  return () => { stopped = true; };
}
