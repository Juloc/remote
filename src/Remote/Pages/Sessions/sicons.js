/* The small icons of the session bands: a thin wrapper over the base's sprite icon (c/dom.js). The sprite address and pack come from the session root's data-icons / data-pack, written by the server.
 * The app's names map to sprite names; a name the sprite lacks is the plain grid (never a failure). */
import { icon as kitIcon } from '../c/dom.js';

const RENAMED = { clip: 'clipboard', app: 'grid' };
const SPRITE = new Set(['more', 'up', 'down', 'plus', 'minus', 'x', 'check', 'copy', 'refresh', 'logout', 'key', 'upload', 'edit', 'monitor', 'folder', 'mail', 'globe', 'keyboard', 'terminal', 'volume', 'clipboard', 'download', 'file', 'zoom-in', 'zoom-out', 'search', 'grid', 'bookmark', 'external', 'left', 'right']);

/** An icon element drawn from the base's sprite. */
export function icon(name) {
  const mapped = RENAMED[name] || name;
  return kitIcon(document.querySelector('[data-icons]') ?? document.documentElement, SPRITE.has(mapped) ? mapped : 'grid');
}
