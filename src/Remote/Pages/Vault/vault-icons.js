/* The few icons of the vault, drawn as the base's own icons are (24 by 24, lines of currentColor, the class "icon" of the kit). The paths are those of the base's icon file; "keyboard" is not there
 * (a base ask: an icon for typing). The elements are made with createElementNS and set attributes, never markup from text (SEC-05). */
const NS = 'http://www.w3.org/2000/svg';

const SHAPES = {
  key: [['circle', { cx: 8, cy: 15, r: 4 }], ['path', { d: 'm10.8 12.2 8-8M16 7l3 3' }]],
  copy: [['rect', { x: 8, y: 8, width: 12, height: 12, rx: 2 }], ['path', { d: 'M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2' }]],
  more: [['circle', { cx: 5, cy: 12, r: 1.4, class: 'd' }], ['circle', { cx: 12, cy: 12, r: 1.4, class: 'd' }], ['circle', { cx: 19, cy: 12, r: 1.4, class: 'd' }]],
  eye: [['path', { d: 'M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z' }], ['circle', { cx: 12, cy: 12, r: 3 }]],
  'eye-off': [['path', { d: 'M3 3l18 18M10.6 5.1A10.4 10.4 0 0 1 12 5c6.4 0 10 7 10 7a17.6 17.6 0 0 1-3 3.9M6.5 6.6A17.4 17.4 0 0 0 2 12s3.6 7 10 7a10 10 0 0 0 4.3-1M9.9 9.9a3 3 0 0 0 4.2 4.2' }]],
  'chevron-down': [['path', { d: 'm6 9 6 6 6-6' }]],
  up: [['path', { d: 'm6 15 6-6 6 6' }]],
  clock: [['circle', { cx: 12, cy: 12, r: 8.5 }], ['path', { d: 'M12 7.5V12l3 2' }]],
  note: [['path', { d: 'M6 3h9l4 4v14H6z' }], ['path', { d: 'M9 11h6M9 15h6' }]],
  backspace: [['path', { d: 'M21 5H9l-6 7 6 7h12z' }], ['path', { d: 'm13 10 4 4m0-4-4 4' }]],
  left: [['path', { d: 'm15 18-6-6 6-6' }]],
  edit: [['path', { d: 'M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z' }]],
  search: [['circle', { cx: 11, cy: 11, r: 7 }], ['path', { d: 'm20 20-3.5-3.5' }]],
  lock: [['rect', { x: 4.5, y: 10.5, width: 15, height: 10, rx: 2 }], ['path', { d: 'M8 10.5V7.5a4 4 0 0 1 8 0v3' }]],
  user: [['circle', { cx: 12, cy: 8, r: 4 }], ['path', { d: 'M4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1' }]],
  x: [['path', { d: 'M18 6 6 18M6 6l12 12' }]],
  check: [['path', { d: 'm5 12.5 4.5 4.5L19 7.5' }]],
  plus: [['path', { d: 'M12 5v14M5 12h14' }]],
  keyboard: [['rect', { x: 2, y: 6, width: 20, height: 12, rx: 2 }], ['path', { d: 'M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10' }]],
};

/** An icon element; an unknown name is an empty icon, never a failure. */
export function icon(name) {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  for (const [tag, attrs] of SHAPES[name] ?? []) {
    const n = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
    svg.append(n);
  }
  return svg;
}

/** An element with a class and a text (textContent: SEC-05). */
export function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined && text !== null) n.textContent = text;
  return n;
}

/** A button that is only an icon; `label` is its name and its tooltip. */
export function iconButton(name, label, fn, cls = '') {
  const b = el('button', 'vt-ib' + (cls ? ' ' + cls : '')); b.type = 'button'; b.title = label; b.setAttribute('aria-label', label); b.append(icon(name));
  b.addEventListener('click', (e) => { e.stopPropagation(); fn(e, b); });
  return b;
}

/** A button that reads as a link. */
export function link(text, fn) { const b = el('button', 'vt-link', text); b.type = 'button'; b.addEventListener('click', fn); return b; }

/** The first element below `node` (itself included) that fits; null when there is none. */
export function find(node, fits) {
  if (!node) return null;
  if (fits(node)) return node;
  for (const child of node.children ?? []) { const hit = find(child, fits); if (hit) return hit; }
  return null;
}
