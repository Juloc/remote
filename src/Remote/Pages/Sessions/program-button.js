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

/** A list of programs longer than this gets a search field at its top. */
export const SEARCH_FROM = 12;

/**
 * Puts a search field at the top of every list under <root> that holds more than SEARCH_FROM of the programs <labels> (the menu of the "+", the "Windows" menu, the phone's sheet: the bars draw them, this only adds to them).
 * Typing narrows the list; Enter starts the first one left, the arrows walk through them. <texts> = { search, none }; <focus> puts the cursor in the field (not on a phone: its keyboard would cover the list).
 */
export function addProgramSearch(root, labels, texts, focus) {
  const names = new Set(labels), lists = new Map();
  for (const row of root.querySelectorAll('.menu-item, .btn.mrow')) {
    if (!names.has(row.querySelector('span')?.textContent)) continue;
    const list = row.parentElement;
    if (!lists.has(list)) lists.set(list, []);
    lists.get(list).push(row);
  }
  for (const [list, rows] of lists) {
    if (rows.length <= SEARCH_FROM || list.querySelector('input[type="search"]')) continue;
    const input = el('input', 'input'); input.type = 'search'; input.placeholder = texts.search; input.setAttribute('aria-label', texts.search); input.autocomplete = 'off';
    Object.assign(input.style, { position: 'sticky', top: '0', zIndex: '1', width: '100%', flex: 'none' });
    const none = el('p', 'menu-label', texts.none); none.hidden = true;
    const left = () => rows.filter((r) => !r.hidden);
    input.addEventListener('input', () => {
      const q = input.value.trim().toLocaleLowerCase();
      for (const r of rows) r.hidden = !r.querySelector('span').textContent.toLocaleLowerCase().includes(q);
      none.hidden = left().length > 0;
    });
    const walk = (e) => {
      const shown = left();
      if (e.key === 'Enter' && e.target === input) { e.preventDefault(); shown[0]?.click(); return; }
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      const at = shown.indexOf(e.target), to = at + (e.key === 'ArrowDown' ? 1 : -1);
      if (at < 0 && e.target !== input) return;
      e.preventDefault();
      (to < 0 ? input : shown[Math.min(to, shown.length - 1)])?.focus();
    };
    input.addEventListener('keydown', walk);
    for (const r of rows) r.addEventListener('keydown', walk);
    list.insertBefore(input, rows[0]);
    list.insertBefore(none, rows[0]);
    // a long menu scrolls inside the screen
    if (list.classList.contains('menu')) Object.assign(list.style, { maxHeight: '60dvh', overflowY: 'auto' });
    if (focus) input.focus({ preventScroll: true });
  }
}
