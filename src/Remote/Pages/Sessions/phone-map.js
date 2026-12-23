/* =====================================================================
 * The small map of a zoomed picture on a phone (the approved plan of the look, part 3): the whole picture in the corner, with the part that shows marked. Drawn from the canvases of the picture itself; nothing is kept.
 * ===================================================================== */
import { el } from './session-core.js';

/** @param {{stage: HTMLElement, display: ()=>object|null, zoom: ()=>number, width?: ()=>number}} o */
export function createPictureMap({ stage, display, zoom, width = () => 62 }) {
  const map = el('div', 'pmap'), canvas = el('canvas'), seen = el('i');
  map.hidden = true; map.setAttribute('aria-hidden', 'true'); map.append(canvas, seen);
  stage.append(map);
  let timer = 0;
  function draw() {
    const d = display();
    const on = !!d && zoom() > 1.05 && d.getWidth() > 0;
    map.hidden = !on;
    if (!on) { clearInterval(timer); timer = 0; return; }
    if (!timer) timer = setInterval(draw, 1000);
    const w = width(), h = Math.round((w * d.getHeight()) / d.getWidth());
    if (canvas.width !== w * 2 || canvas.height !== h * 2) { canvas.width = w * 2; canvas.height = h * 2; }
    map.style.width = w + 'px'; map.style.height = h + 'px';
    const g = canvas.getContext('2d'), source = d.getElement();
    // the picture and its sharp parts, not the pointer
    for (const layer of [...source.querySelectorAll('canvas')].slice(0, 2)) if (layer.width && layer.height) g.drawImage(layer, 0, 0, canvas.width, canvas.height);
    const all = source.getBoundingClientRect(), view = stage.getBoundingClientRect();
    if (!all.width || !all.height) return;
    const part = (v) => Math.min(100, Math.max(0, v * 100)) + '%';
    const left = (view.left - all.left) / all.width, top = (view.top - all.top) / all.height;
    seen.style.left = part(left); seen.style.top = part(top);
    seen.style.width = part(Math.min(1 - Math.max(0, left), view.width / all.width)); seen.style.height = part(Math.min(1 - Math.max(0, top), view.height / all.height));
  }
  return { draw, remove() { clearInterval(timer); map.remove(); } };
}
