/* =====================================================================
 * A small sheet that says in words what works (the sound and microphone check, the clipboard check). Each line has a mark (a tick, a cross or a dot for a note) and a sentence; the lines are asked again every
 * second while the sheet is open. Texts only as textContent (SEC-05). The lines come from audiodiag.js and clipdiag.js.
 * ===================================================================== */
import { el } from './session-core.js';
import { createSheet } from './session-frame.js';

const MARK = (ok) => (ok === true ? '✓' : ok === false ? '✗' : '·');

/** @param {object} frame  the session frame; @param {{ title: string, lines: () => Promise<{ok, text}[]> | {ok, text}[], close: string }} o */
export function createDiagSheet(frame, o) {
  let timer = 0;
  const stop = () => { clearInterval(timer); timer = 0; };
  const sheet = createSheet(frame, { title: o.title, cls: 'sheet-diag', persist: true, onClose: stop });
  const list = el('ul', 'diag-lines'), head = el('p', 'sheet-title', o.title), close = el('button', 'btn', o.close);
  close.type = 'button'; close.addEventListener('click', () => sheet.close());
  sheet.body.append(head, list, close);
  async function paint() {
    let lines = [];
    try { lines = await o.lines(); } catch { lines = []; }
    list.replaceChildren(...lines.map((l) => { const li = el('li', 'diag-line ' + (l.ok === true ? 'ok' : l.ok === false ? 'bad' : 'note')); li.append(el('b', 'diag-mark', MARK(l.ok)), el('span', '', ' ' + l.text)); return li; }));
  }
  return {
    isOpen: sheet.isOpen,
    open() { sheet.open(); paint(); stop(); timer = setInterval(paint, 1000); },
    toggle() { if (sheet.isOpen()) sheet.close(); else this.open(); },
    close: () => sheet.close(),
  };
}
