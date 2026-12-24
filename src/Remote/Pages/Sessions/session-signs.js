/* =====================================================================
 * The signs of the session menus, the bar and the start page: the kit's own (two tones, as in every app), by the names the menus use. SHAPES are the few the kit's sheet does not have, drawn 24 x 24 with a 1.75 line in the
 * colour of the text; they are constants of this file, never text of a person or a machine. sign(name) makes the element (a name it does not know draws nothing).
 * ===================================================================== */
import { icon as kitIcon } from '../c/dom.js';

const KIT = {
  net: 'plug', kb: 'keyboard', monitor: 'monitor', vol: 'volume', voloff: 'volume-off', folder: 'folder', clip: 'clipboard', term: 'terminal', down: 'down', up: 'up', left: 'left', right: 'right', activity: 'activity',
  refresh: 'refresh', copy: 'copy', phone: 'phone', grid: 'grid', key: 'key', edit: 'edit', sliders: 'sliders', bot: 'bot', clock: 'clock', x: 'x', logout: 'logout', home: 'home', wifi: 'wifi', globe: 'globe', bolt: 'bolt',
  full: 'fullscreen', fullexit: 'fullscreen-exit', external: 'external', search: 'search', plus: 'plus', minus: 'minus', play: 'play', pause: 'pause', mic: 'mic', micoff: 'mic-off', trash: 'trash', download: 'download',
  upload: 'upload', disk: 'disk', cpu: 'cpu', ram: 'memory', pin: 'pin', lock: 'lock', image: 'image', file: 'file', check: 'check', dots: 'more', grip: 'grip', laptop: 'laptop', more: 'more-vertical', archive: 'archive',
  bookmark: 'bookmark',
};

const SHAPES = {
  text: '<path d="M5 6.500V5h14v1.500M12 5v14M9.500 19h5"/>',
  dock: '<rect x="3" y="4" width="18" height="16" rx="2.500"/><path d="M7.500 16h9"/>',
  splitr: '<rect x="3" y="4.500" width="18" height="15" rx="2.500"/><path d="M12 4.500v15"/>',
  splitd: '<rect x="3" y="4.500" width="18" height="15" rx="2.500"/><path d="M3 12h18"/>',
  paste: '<path d="M8 4.500H6.500A1.500 1.500 0 0 0 5 6v13.500A1.500 1.500 0 0 0 6.500 21h11a1.500 1.500 0 0 0 1.500-1.500V6a1.500 1.500 0 0 0-1.500-1.500H16"/><rect x="8.500" y="2.500" width="7" height="4" rx="1.500"/><path d="M12 10v7m-3-3 3 3 3-3"/>',
  max: '<rect x="5.500" y="5.500" width="13" height="13" rx="2"/>',
  rest: '<rect x="4.500" y="8" width="11.500" height="11.500" rx="2"/><path d="M8.500 8V6.500a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H16"/>',
  win: '<g fill="currentColor" stroke="none"><rect x="4" y="4" width="7.200" height="7.200" rx="1.300"/><rect x="12.800" y="4" width="7.200" height="7.200" rx="1.300"/><rect x="4" y="12.800" width="7.200" height="7.200" rx="1.300"/><rect x="12.800" y="12.800" width="7.200" height="7.200" rx="1.300"/></g>',
  pad: '<rect x="3.500" y="4.500" width="17" height="15" rx="2.500"/><path d="M3.500 14.500h17M12 14.500v5"/>',
  tap: '<path d="M9 13V5.800a1.800 1.800 0 0 1 3.600 0v4.700l4.900 1a2 2 0 0 1 1.600 2.300l-.7 4.100a3 3 0 0 1-3 2.600h-3.200a3 3 0 0 1-2.400-1.200l-3.900-4.200a1.600 1.600 0 0 1 2.400-2.100z"/>',
  kbdown: '<rect x="2.500" y="3.500" width="19" height="11" rx="2.500"/><path d="M6.500 7.500h.01M10 7.500h.01M13.500 7.500h.01M17 7.500h.01M8 11h8M9 18l3 3 3-3"/>',
};

export const SIGNS = [...Object.keys(KIT), ...Object.keys(SHAPES)];

const cache = new Map();
export function sign(name, cls = '') {
  if (Object.hasOwn(KIT, name)) {
    const node = kitIcon(document.querySelector('[data-icons]') ?? document.documentElement, KIT[name]);
    node.classList.add('xi', ...cls.split(' ').filter(Boolean));
    return node;
  }
  let shape = cache.get(name);
  if (!shape) {
    shape = new DOMParser().parseFromString(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">${SHAPES[name] || ''}</svg>`, 'image/svg+xml').documentElement;
    cache.set(name, shape);
  }
  const node = document.importNode(shape, true);
  node.setAttribute('class', cls ? 'xi ' + cls : 'xi');
  node.setAttribute('aria-hidden', 'true');
  return node;
}
