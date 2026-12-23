/* =====================================================================
 * The small list of what is being copied, at the bottom of the file panel (docs/DECISIONS.md 42): name, "3 of 12 files, 40 MB of 2.1 GB", a bar and cancel; at the end one line with the result, gone after a while.
 * The elements of a line are kept while it runs, so the keyboard stays on its button.
 * ===================================================================== */
import { t } from './i18n.js';
import { el } from './session-core.js';
import { icon } from './sicons.js';
import { percent, progressText, resultText } from './files-logic.js';
import { ended } from './file-transfers.js';

const GONE_MS = 8000, GONE_FAILED_MS = 30000;

/** transfers: createTransfers(). Returns { node, paint() }. */
export function createProgress(transfers) {
  const node = el('div', 'f-jobs'), lines = new Map();
  node.hidden = true; node.setAttribute('aria-label', t('rs.js.f.jobs'));

  function line(task) {
    const box = el('div', 'f-job'), head = el('div', 'f-job-head'), name = el('span', 'f-job-name', task.name), x = el('button', 'btn ghost icon-only f-job-x');
    x.type = 'button'; x.append(icon('x'));
    x.addEventListener('click', () => (ended(task) ? transfers.remove(task.id) : transfers.cancel(task.id)));
    const text = el('div', 'f-job-text'), bar = el('progress', 'f-job-bar'); bar.max = 100;
    head.append(name, x); box.append(head, text, bar);
    node.append(box);
    return { box, x, text, bar, done: false };
  }

  function paint() {
    const tasks = transfers.tasks(), ids = new Set(tasks.map((x) => x.id));
    for (const [id, l] of lines) if (!ids.has(id)) { l.box.remove(); lines.delete(id); }
    for (const task of tasks) {
      let l = lines.get(task.id);
      if (!l) { l = line(task); lines.set(task.id, l); }
      const over = ended(task);
      l.x.setAttribute('aria-label', t(over ? 'rs.js.close' : 'rs.js.cancel'));
      l.bar.hidden = over; l.bar.value = percent(task);
      l.box.classList.toggle('failed', task.state === 'failed');
      const text = over ? resultText(task, t) : progressText(task, t);
      if (l.text.textContent !== text) l.text.textContent = text;
      if (over && !l.done) { l.done = true; setTimeout(() => transfers.remove(task.id), task.state === 'failed' || task.partLeft ? GONE_FAILED_MS : GONE_MS); }
    }
    node.hidden = !tasks.length;
  }
  return { node, paint };
}
