/* =====================================================================
 * The button of a program on the window bar, the same on a computer (taskbar icon) and a phone (chip): its icon (from iconSrc) or the letter chip,
 * the count of its windows, the "on" class for the active program and "dim" when all its windows are minimised. cls is the button's own class
 * ('tbtn', 'chip round'); labelMax cuts the name for the label. What the machine reports is only the src of an image or textContent (SEC-05).
 * ===================================================================== */
import { el } from './session-core.js';
import { iconSrc, chipLetter, allMinimized } from './remote-apps.js';

export function programButton(g, cls, labelMax) {
  const b = el('button', cls + (g.active ? ' on' : '') + (allMinimized(g) ? ' dim' : '')); b.type = 'button';
  b.setAttribute('aria-label', String(g.name).slice(0, labelMax));
  const src = iconSrc(g.icon);
  if (src) { const img = el('img'); img.alt = ''; img.src = src; b.append(img); } else { b.classList.add('letter'); b.append(el('span', 'ltr', chipLetter(g))); }
  if (g.windows.length > 1) b.append(el('span', 'cnt', String(g.windows.length)));
  return b;
}
