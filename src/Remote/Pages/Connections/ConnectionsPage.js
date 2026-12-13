import { wireDeskOpen } from './desk-open.js';

// "Open" of a row asks the desk for a window when the page runs in the desk (decision 21); the window is named like the connection
wireDeskOpen((a) => (a.closest('tr, [role="row"]')?.querySelector('a[href^="/connections/"]')?.textContent || '').trim());
