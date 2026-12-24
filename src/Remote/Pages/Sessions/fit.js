/* =====================================================================
 * Where the picture of a session lies and how a point on the screen maps back to the remote machine. Pure (no DOM): tests/frontend/session/fit.test.mjs.
 * Moved from JulOS (app.js fitDisplay, 1352-1369, and the mouse of 1957-1966): the width of the stage decides the scale; a fixed resolution is fitted whole with margins (letterbox); where the
 * picture fits the screen 1:1 (scale x devicePixelRatio near 1) it stays exactly there, or it would be soft everywhere.
 * ===================================================================== */
import { letterbox } from './touch-gestures.js';
import { workRect, displayOffset } from './taskbar-geom.js';

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

/**
 * stage {w,h} in CSS pixels (layout size, not scaled), pic {w,h} in pixels of the remote machine. Returns { scale, x, y }: the scale of the picture and the margins (x, y) of its top left corner.
 * tb: the panel of the machine cut out of the picture (taskbar-geom.js): the scale fits the rest, and the picture is moved so the strip lies outside the stage (top and left: a negative margin).
 */
export function fitPicture({ stage, pic, dpr = 1, fixed = false, tb = null }) {
  if (!(pic.w > 0 && pic.h > 0 && stage.w > 0 && stage.h > 0)) return { scale: 1, x: 0, y: 0 };
  const vis = fixed || !tb ? { w: pic.w, h: pic.h } : workRect(pic, tb);
  let scale = fixed ? letterbox(stage, pic).scale : stage.w / vis.w;
  if (Math.abs(scale * dpr - 1) < 0.02) scale = 1 / dpr;
  const lb = fixed ? letterbox(stage, pic, scale) : { x: 0, y: 0 };
  const off = fixed || !tb ? { x: 0, y: 0 } : displayOffset(pic, tb);
  return { scale, x: off.x * scale + lb.x, y: off.y * scale + lb.y };
}

/** Where the old picture (w x h) stands in a canvas of a new size until the first picture of that size comes: whole, in its own shape, in the middle. */
export function keepShape(old, to) {
  const s = Math.min(to.w / old.w, to.h / old.h), w = Math.round(old.w * s), h = Math.round(old.h * s);
  return { x: Math.round((to.w - w) / 2), y: Math.round((to.h - h) / 2), w, h };
}

/**
 * The point of the remote machine under the pointer. rect is the box of the picture on the screen as the browser reports it (it already holds the margins, the scale and the zoom of the view),
 * pic its size in remote pixels. A point in a margin counts as the edge of the picture.
 */
export function toRemote(cx, cy, rect, pic) {
  if (!(rect.width > 0 && rect.height > 0 && pic.w > 0 && pic.h > 0)) return { x: 0, y: 0 };
  return { x: Math.round(clamp((cx - rect.left) * pic.w / rect.width, 0, pic.w - 1)), y: Math.round(clamp((cy - rect.top) * pic.h / rect.height, 0, pic.h - 1)) };
}

/** The transform of the wrapper of the picture: the margins and the pan of the view, then the zoom of the view (origin top left). */
export function viewTransform(base, view) {
  const x = base.x + (view.x || 0), y = base.y + (view.y || 0), z = view.z > 1 ? ` scale(${view.z})` : '';
  return x || y || z ? `translate(${x}px, ${y}px)${z}` : '';
}
