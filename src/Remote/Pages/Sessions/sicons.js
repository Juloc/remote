/* The small icons of the session bands, drawn like the base's own (24 by 24, lines of currentColor, the class "icon" of the kit). The paths are those of the base's icon file; the ones the base lacks
 * (keyboard, terminal, volume, clip, zoom) are stopgaps, asked of the base chief chat (CODE-07). Made with createElementNS and set attributes, never markup from text (SEC-05). */
const NS = 'http://www.w3.org/2000/svg';
const P = {
  more: [['c', 12, 5], ['c', 12, 12], ['c', 12, 19]],
  up: ['m18 15-6-6-6 6'], down: ['m6 9 6 6 6-6'], plus: ['M12 5v14M5 12h14'], minus: ['M5 12h14'], x: ['M18 6 6 18M6 6l12 12'], check: ['m5 12.5 4.5 4.5L19 7.5'],
  copy: ['M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2', ['r', 8, 8, 12, 12, 2]],
  refresh: ['M20 11a8 8 0 0 0-14.5-4.5L4 8M4 4v4h4M4 13a8 8 0 0 0 14.5 4.5L20 16M20 20v-4h-4'],
  logout: ['M9 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h3M15 8l4 4-4 4M19 12H9'],
  key: [['ci', 8, 15, 4], 'm10.8 12.2 8-8M16 7l3 3'],
  upload: ['M12 15V4M7 9l5-5 5 5M5 15v3a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-3'],
  edit: ['M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z'],
  monitor: [['r', 2.5, 3.5, 19, 13, 2], 'M8 21h8M12 16.5V21'],
  folder: ['M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.7-.9l-.8-1.2A2 2 0 0 0 7.9 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2z'],
  mail: [['r', 3, 5, 18, 14, 2], 'm3.5 7 8.5 6 8.5-6'],
  globe: [['ci', 12, 12, 10], 'M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z'],
  keyboard: [['r', 2.5, 6, 19, 12, 2.5], 'M6 10h.01M9.5 10h.01M13 10h.01M16.5 10h.01M7 14h10'],
  terminal: [['r', 3, 4.5, 18, 15, 2.5], 'm7 10 3 2.5L7 15M12.5 15H17'],
  volume: ['M4 9.5h3.5L12 6v12l-4.5-3.5H4zM15.5 9a4 4 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11'],
  clip: [['r', 5, 4.5, 14, 16.5, 2.5], 'M9 4.5V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v.5M8.5 11h7M8.5 15h5'],
  'zoom-in': [['ci', 11, 11, 7], 'm20 20-3.5-3.5M11 8v6M8 11h6'],
  'zoom-out': [['ci', 11, 11, 7], 'm20 20-3.5-3.5M8 11h6'],
  search: [['ci', 11, 11, 7], 'm20 20-3.5-3.5'],
  app: [['r', 4, 4, 16, 16, 3], 'M4 9h16'],
};
const node = (tag, attrs) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v)); return n; };
/** An icon element; an unknown name is the plain app icon, never a failure. */
export function icon(name) {
  const svg = node('svg', { class: 'icon', viewBox: '0 0 24 24', 'aria-hidden': 'true', focusable: 'false' });
  for (const p of P[name] || P.app) {
    if (typeof p === 'string') svg.append(node('path', { d: p }));
    else if (p[0] === 'c') svg.append(node('circle', { cx: p[1], cy: p[2], r: 1.4, fill: 'currentColor', stroke: 'none' }));
    else if (p[0] === 'ci') svg.append(node('circle', { cx: p[1], cy: p[2], r: p[3] }));
    else if (p[0] === 'r') svg.append(node('rect', { x: p[1], y: p[2], width: p[3], height: p[4], rx: p[5] }));
  }
  return svg;
}
