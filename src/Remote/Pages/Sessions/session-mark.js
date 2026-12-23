/* The mark of a machine as the base draws it (ServerMark: a square in one of ten colours with a short label and a sign in its corner), made by the script for the bar and the switch list. */
import { el } from './session-core.js';
import { sign } from './session-signs.js';

export function markOf(colour, label, kind, size = 22) {
  const node = el('span', 'mk cat-' + (Number.isInteger(+colour) ? +colour % 10 : 0));
  node.dataset.l = String(label || '?').slice(0, 4);
  node.style.setProperty('--s', size + 'px');
  node.setAttribute('aria-hidden', 'true');
  const corner = el('i'); corner.append(sign(kind === 'ssh' ? 'term' : 'monitor')); node.append(corner);
  return node;
}
