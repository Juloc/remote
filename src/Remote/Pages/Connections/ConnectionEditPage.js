import { wireDeskOpen } from './desk-open.js';

// "Open" asks the desk for a window when the page runs in the desk (decision 21); the window is named like the connection
wireDeskOpen(() => (document.querySelector('h1')?.textContent || '').trim());
