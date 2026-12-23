import { wireDeskOpen } from './desk-open.js';

// "Open" of a row asks the desk for a window when the page runs in the desk (decision 21); the window is named like the connection
wireDeskOpen((a) => (a.querySelector('.st-name strong')?.textContent || a.closest('tr, [role="row"]')?.querySelector('.c-title a[href^="/session/"]')?.textContent || '').trim());

// In a window of the desk the row at the top is the window's own title bar: "+ Rechner" stands there (base.desk.bar) and opens the same dialog
const add = document.querySelector('.st-add a');
if (add && typeof window.baseDesk?.bar === 'function') {
  const words = add.textContent.trim();
  // a desk before the groups does not know the plus and would drop the button with it
  window.baseDesk.on('hello', (m) => { if (Array.isArray(m?.can) && m.can.includes('bar')) { add.parentElement.hidden = add.hidden = true; window.baseDesk.bar([{ id: 'add', ...(m.can.includes('groups') ? { icon: 'plus', go: true } : {}), text: words, label: words }]); } });
  window.baseDesk.on('tool', (m) => { if (m?.id === 'add') add.click(); });
  window.baseDesk.hello();
}

// "New Claude connection" and "New Codex connection" make sense for a terminal only. The row menu is one template for every row (a base part), so the two entries are taken out of the menus of the other kinds.
const prune = () => {
  for (const row of document.querySelectorAll('tr.t-row')) {
    const kind = row.querySelector('[data-kind]')?.dataset.kind;
    if (!kind || kind === 'ssh') continue;
    for (const a of row.querySelectorAll('.menu a[href*="as=claude"], .menu a[href*="as=codex"]')) a.remove();
  }
};
prune();
new MutationObserver(prune).observe(document.body, { childList: true, subtree: true });
