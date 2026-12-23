/* =====================================================================
 * The signs of the session menus, the bar and the start page, as the approved drawing has them: 24 x 24, drawn with a 1.75 line in the colour of the text, with a tinted area where the sheet asks for one (--icon-area).
 * They are constants of this file, never text of a person or a machine; sign(name) makes the element (a name it does not know draws nothing).
 * ===================================================================== */
const SHAPES = {
  net: '<circle fill="var(--icon-area,none)" cx="12" cy="18.500" r="2"/><path d="M8.300 14.600a5.300 5.300 0 0 1 7.400 0M5.300 11.300a9.600 9.600 0 0 1 13.400 0M2.500 8a13.700 13.700 0 0 1 19 0"/>',
  kb: '<rect fill="var(--icon-area,none)" x="2.500" y="6" width="19" height="12" rx="2.500"/><path d="M6.500 10h.01M10 10h.01M13.500 10h.01M17 10h.01M8 14.200h8"/>',
  monitor: '<rect fill="var(--icon-area,none)" x="2.5" y="3.5" width="19" height="13" rx="2"/><path d="M8 21h8M12 16.5V21"/>',
  vol: '<path fill="var(--icon-area,none)" d="M4 9.500v5h3.500l4.500 4v-13l-4.500 4z"/><path d="M15.500 9a4.200 4.200 0 0 1 0 6M18 6.500a7.800 7.800 0 0 1 0 11"/>',
  voloff: '<path d="M4 9.500v5h3.500l4.500 4v-13l-4.500 4zM16 9.500l5 5m0-5-5 5"/>',
  folder: '<path fill="var(--icon-area,none)" d="M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.7-.9l-.8-1.2A2 2 0 0 0 7.9 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2z"/>',
  clip: '<rect fill="var(--icon-area,none)" x="5" y="4.500" width="14" height="16.500" rx="2.500"/><rect x="9" y="2.500" width="6" height="4" rx="1.500"/><path d="M9 11.500h6M9 15.500h4"/>',
  term: '<rect fill="var(--icon-area,none)" x="3" y="4.500" width="18" height="15" rx="2.500"/><path d="m7 9.500 3 2.500-3 2.500M12.500 15H17"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  up: '<path d="m18 15-6-6-6 6"/>',
  left: '<path d="m15 18-6-6 6-6"/>',
  right: '<path d="m9 18 6-6-6-6"/>',
  activity: '<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>',
  refresh: '<path d="M20 11a8 8 0 0 0-14.5-4.5L4 8M4 4v4h4M4 13a8 8 0 0 0 14.5 4.5L20 16M20 20v-4h-4"/>',
  copy: '<rect fill="var(--icon-area,none)" x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  phone: '<rect fill="var(--icon-area,none)" x="6.5" y="2.5" width="11" height="19" rx="2.5"/><path d="M11 18.5h2"/>',
  grid: '<path fill="var(--icon-area,none)" d="M3 3h7v7H3zM14 3h7v7h-7zM14 14h7v7h-7zM3 14h7v7H3z"/>',
  key: '<circle fill="var(--icon-area,none)" cx="8" cy="15" r="4"/><path d="m10.8 12.2 8-8M16 7l3 3"/>',
  edit: '<path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  sliders: '<path d="M21 4h-7M10 4H3M21 12h-9M8 12H3M21 20h-5M12 20H3M14 2v4M8 10v4M16 18v4"/>',
  bot: '<rect x="5" y="8" width="14" height="11" rx="4"/><path d="M12 4v4M9.5 13v1.2M14.5 13v1.2"/>',
  clock: '<circle fill="var(--icon-area,none)" cx="12" cy="12" r="10"/><path d="M12 6.5V12l3.5 2"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  logout: '<path d="M9 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h3M15 8l4 4-4 4M19 12H9"/>',
  home: '<path fill="var(--icon-area,none)" d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  wifi: '<path d="M2 8.8a15 15 0 0 1 20 0M5 12.6a10 10 0 0 1 14 0M8.5 16.3a5 5 0 0 1 7 0"/><circle fill="currentColor" stroke="none" cx="12" cy="19.8" r="1.4"/>',
  globe: '<circle fill="var(--icon-area,none)" cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>',
  text: '<path d="M5 6.500V5h14v1.500M12 5v14M9.500 19h5"/>',
  bolt: '<path fill="var(--icon-area,none)" d="M13 2 4.5 13.5H11L10 22l8.5-11.5H12z"/>',
  full: '<path d="M4 9V5.500A1.500 1.500 0 0 1 5.500 4H9M15 4h3.500A1.500 1.500 0 0 1 20 5.500V9M20 15v3.500a1.500 1.500 0 0 1-1.500 1.500H15M9 20H5.500A1.500 1.500 0 0 1 4 18.500V15"/>',
  external: '<path d="M14 4h6v6M20 4l-8.5 8.5M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4"/>',
  dock: '<rect x="3" y="4" width="18" height="16" rx="2.500"/><path d="M7.500 16h9"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  splitr: '<rect x="3" y="4.500" width="18" height="15" rx="2.500"/><path d="M12 4.500v15"/>',
  splitd: '<rect x="3" y="4.500" width="18" height="15" rx="2.500"/><path d="M3 12h18"/>',
  paste: '<path d="M8 4.500H6.500A1.500 1.500 0 0 0 5 6v13.500A1.500 1.500 0 0 0 6.500 21h11a1.500 1.500 0 0 0 1.500-1.500V6a1.500 1.500 0 0 0-1.500-1.500H16"/><rect x="8.500" y="2.500" width="7" height="4" rx="1.500"/><path d="M12 10v7m-3-3 3 3 3-3"/>',
  play: '<path fill="var(--icon-area,none)" d="M7 4.5v15l12-7.5z"/>',
  pause: '<path d="M9 5v14M15 5v14"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.500 11.500a6.500 6.500 0 0 0 13 0M12 18v3"/>',
  micoff: '<path d="M9 9V6a3 3 0 0 1 6 0v5M5.500 11.500a6.500 6.500 0 0 0 10.500 5M12 18v3M4 4l16 16"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>',
  download: '<path d="M12 3v12m0 0-4-4m4 4 4-4M5 21h14"/>',
  upload: '<path d="M12 15V4M7 9l5-5 5 5M5 15v3a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-3"/>',
  disk: '<rect x="3" y="5" width="18" height="14" rx="3.5"/><path d="M3 14h18M7 17h.01M10.5 17h.01"/>',
  pin: '<path d="M9 3.500h6l-.8 6 3.300 3.500h-11l3.300-3.500zM12 13v7.500"/>',
  lock: '<rect fill="var(--icon-area,none)" x="4.5" y="10.5" width="15" height="10" rx="2"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/>',
  image: '<rect fill="var(--icon-area,none)" x="3" y="4" width="18" height="16" rx="2.5"/><circle cx="9" cy="9.5" r="1.6"/><path d="M3.5 17.5l5.5-5.5 4 4 2.5-2.5 5 5"/>',
  file: '<path fill="var(--icon-area,none)" d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  dots: '<g fill="currentColor" stroke="none"><circle cx="5" cy="12" r="1.700"/><circle cx="12" cy="12" r="1.700"/><circle cx="19" cy="12" r="1.700"/></g>',
  max: '<rect x="5.500" y="5.500" width="13" height="13" rx="2"/>',
  rest: '<rect x="4.500" y="8" width="11.500" height="11.500" rx="2"/><path d="M8.500 8V6.500a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H16"/>',
  win: '<g fill="currentColor" stroke="none"><rect x="4" y="4" width="7.200" height="7.200" rx="1.300"/><rect x="12.800" y="4" width="7.200" height="7.200" rx="1.300"/><rect x="4" y="12.800" width="7.200" height="7.200" rx="1.300"/><rect x="12.800" y="12.800" width="7.200" height="7.200" rx="1.300"/></g>',
  grip: '<g fill="currentColor" stroke="none"><circle cx="9" cy="6" r="1.500"/><circle cx="15" cy="6" r="1.500"/><circle cx="9" cy="12" r="1.500"/><circle cx="15" cy="12" r="1.500"/><circle cx="9" cy="18" r="1.500"/><circle cx="15" cy="18" r="1.500"/></g>',
  pad: '<rect x="3.500" y="4.500" width="17" height="15" rx="2.500"/><path d="M3.500 14.500h17M12 14.500v5"/>',
  tap: '<path d="M9 13V5.800a1.800 1.800 0 0 1 3.600 0v4.700l4.900 1a2 2 0 0 1 1.600 2.300l-.7 4.100a3 3 0 0 1-3 2.600h-3.200a3 3 0 0 1-2.400-1.200l-3.900-4.200a1.600 1.600 0 0 1 2.400-2.100z"/>',
  laptop: '<rect fill="var(--icon-area,none)" x="5" y="5" width="14" height="10" rx="1.5"/><path d="M2.5 19h19"/>',
  more: '<circle fill="currentColor" stroke="none" cx="12" cy="5" r="1.4"/><circle fill="currentColor" stroke="none" cx="12" cy="12" r="1.4"/><circle fill="currentColor" stroke="none" cx="12" cy="19" r="1.4"/>',
  archive: '<rect fill="var(--icon-area,none)" x="3" y="4" width="18" height="4" rx="1"/><path fill="var(--icon-area,none)" d="M5 8v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M10 12h4"/>',
  kbdown: '<rect x="2.500" y="3.500" width="19" height="11" rx="2.500"/><path d="M6.500 7.500h.01M10 7.500h.01M13.500 7.500h.01M17 7.500h.01M8 11h8M9 18l3 3 3-3"/>',
  bookmark: '<path fill="var(--icon-area,none)" d="M6 3h12a1 1 0 0 1 1 1v17l-7-4.5L5 21V4a1 1 0 0 1 1-1z"/>',
};

export const SIGNS = Object.keys(SHAPES);

const cache = new Map();
export function sign(name, cls = '') {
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
