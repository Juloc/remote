import { wireDeskOpen, startBar, deskTitle, inDeskWindow, readDeskPage } from './desk-open.js';

// "Open" of a row asks the desk for a window when the page runs in the desk (decision 21); the window is named like the connection
wireDeskOpen((a) => (a.querySelector('.st-name strong')?.textContent || a.closest('tr, [role="row"]')?.querySelector('.c-title a[href^="/session/"]')?.textContent || '').trim());

// a window that showed a machine and came back here is the app's own again, also by its name
if (inDeskWindow(readDeskPage())) deskTitle('');

// In a window of the desk the row at the top is the window's own title bar: "+ Rechner" stands there (base.desk.bar) and opens the same dialog; a desk that keeps the window's name there takes the whole row's place (deviation D1)
const add = document.querySelector('.st-add a');
if (add && typeof window.baseDesk?.bar === 'function') {
  const words = add.textContent.trim();
  let told = null;
  window.baseDesk.on('hello', (m) => {
    const bar = startBar(m?.can, words);
    if (!bar) return;
    add.parentElement.hidden = add.hidden = true;
    const head = add.closest('.shell-head');
    if (bar.whole && head) head.hidden = true;
    window.baseDesk.bar(bar.tools);
    told = bar.tools;
  });
  // the desk keeps the bar of a window over a change of page: the key leaves with the page it belongs to, or it would stand dead on the next one ("Back" brings it again)
  addEventListener('pagehide', () => { if (told) window.baseDesk.bar([]); });
  addEventListener('pageshow', (e) => { if (e.persisted && told) window.baseDesk.bar(told); });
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
