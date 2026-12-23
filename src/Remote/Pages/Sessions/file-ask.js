/* =====================================================================
 * The one short question of writing (docs/DECISIONS.md 40 and 42): something of this name is there already. In the file panel it stands in the panel, for the upload through a terminal it is a small dialog with the same words.
 * Resolves { choice: 'replace' | 'keepBoth' | 'skip' | 'cancel', all }. Names are foreign data: textContent only.
 * ===================================================================== */
import { t } from './i18n.js';
import { el } from './session-core.js';

/** host: an element of the panel (null: a dialog over the page). many: offer "for all". */
export function askExists({ name, many = false, host = null }) {
  return new Promise((resolve) => {
    const box = el(host ? 'div' : 'dialog', host ? 'f-ask' : 'rs-sheet f-ask');
    const all = el('input'); all.type = 'checkbox';
    const answer = (choice) => { if (!box.isConnected) return; if (box.open) box.close(); box.remove(); resolve({ choice, all: all.checked }); };
    const button = (choice, label, cls = '') => { const b = el('button', 'btn sm ' + cls, t(label)); b.type = 'button'; b.addEventListener('click', () => answer(choice)); return b; };
    const row = el('div', 'f-ask-row');
    const skip = button('skip', 'rs.js.f.skip');
    row.append(button('replace', 'rs.js.f.replace', 'quiet danger-ink'), button('keepBoth', 'rs.js.f.keep_both'), skip);
    box.setAttribute('role', 'alertdialog');
    box.append(el('p', 'f-ask-text', t('rs.js.f.exists', { name })), row);
    if (many) { const l = el('label', 'f-ask-all'); l.append(all, el('span', '', t('rs.js.f.for_all'))); box.append(l); }
    box.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); answer('cancel'); } });
    if (host) host.append(box);
    else {
      box.addEventListener('cancel', (e) => { e.preventDefault(); answer('cancel'); });
      document.body.append(box); box.showModal();
    }
    skip.focus();
  });
}
