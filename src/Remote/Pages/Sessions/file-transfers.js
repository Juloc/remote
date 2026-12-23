/* =====================================================================
 * The transfers of a session page (docs/DECISIONS.md 42), without any DOM: what one gesture started (copies from computer to computer, uploads from this one) runs one job after the other; a name that is taken is asked about once per name,
 * or once for all; the state of a copy is asked about once a second (slower while the page is hidden) until it is gone. A copy runs on the server and goes on when the page is left (its id is kept for this tab, so the line comes back);
 * an upload needs the page. Tests: tests/frontend/session/file-transfers.test.mjs.
 * ===================================================================== */
import { joinPath } from './files-logic.js';

export const POLL_MS = 1000, HIDDEN_MS = 5000, KEPT_KEY = 'rs.copies';
const LOST_TRIES = 5, BUSY_TRIES = 20;
const ENDED = ['done', 'failed', 'cancelled', 'skipped'];
export const ended = (task) => ENDED.includes(task.state);

/**
 * @param {{client: object, makeFolder: Function, ask: (info: {name: string, many: boolean}) => Promise<{choice: string, all: boolean}>, onChange?: Function, onDone?: Function,
 *          sleep?: (ms: number) => Promise<void>, hidden?: () => boolean, store?: Storage, say: (key: string, p?: object) => string}} o
 * client: createFileCopy(); makeFolder({ connection, path, name, conflict }) -> { ok, name, path } | { ok: false, code, text }; ask: 'choice' is replace, keepBoth, skip or cancel.
 */
export function createTransfers(o) {
  const sleep = o.sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));
  const hidden = o.hidden || (() => false);
  const tasks = [];
  let seq = 0, chain = Promise.resolve();
  const changed = () => o.onChange?.();

  const keep = () => {
    try {
      const running = tasks.filter((x) => x.job && !ended(x)).map((x) => ({ job: x.job, name: x.name, to: x.to, folder: x.folder }));
      if (running.length) o.store?.setItem(KEPT_KEY, JSON.stringify(running)); else o.store?.removeItem(KEPT_KEY);
    } catch { /* this page only */ }
  };

  function make(kind, name, to, folder) {
    const task = { id: ++seq, kind, name, to, folder, state: 'waiting', files: 0, totalFiles: null, bytes: 0, totalBytes: null, skipped: 0, links: 0, error: '', errorName: '', partLeft: '', placed: '', job: null, stopped: false, ctl: new AbortController() };
    tasks.push(task);
    return task;
  }
  function finish(task, state, more = {}) {
    Object.assign(task, more, { state });
    keep(); changed();
    o.onDone?.(task);
  }
  const fail = (task, r) => finish(task, 'failed', { error: r.text || '', errorName: r.name || task.errorName, partLeft: r.partLeft || task.partLeft });

  /** The answer for a name that is taken; one answer "for all" serves the rest of the gesture. */
  async function answer(batch, name, many) {
    if (batch.all) return batch.all;
    const r = await o.ask({ name, many });
    if (r.all) batch.all = r.choice;
    return r.choice;
  }

  /** Runs a call that is refused while a name is taken: asks, and runs it again with what was chosen. */
  async function withConflict(batch, name, many, first, call) {
    let conflict = first;
    for (let busy = 0; ;) {
      const r = await call(conflict);
      if (r.ok) return r;
      if (r.code === 'files.copy_busy' && busy++ < BUSY_TRIES) { await sleep(3 * POLL_MS); continue; }
      if (r.code !== 'files.exists' || conflict !== 'ask') return r;
      const choice = await answer(batch, r.name || name, many);
      if (choice === 'skip') return { ok: false, skip: true };
      if (choice === 'cancel') return { ok: false, code: 'cancelled', cancel: true };
      conflict = choice;
    }
  }

  async function watch(task) {
    for (let lost = 0; ;) {
      await sleep(hidden() ? HIDDEN_MS : POLL_MS);
      const s = await o.client.state(task.job);
      if (!s.ok) {
        if (s.code === 'files.unreachable' && ++lost < LOST_TRIES) continue;
        return fail(task, s);
      }
      lost = 0;
      Object.assign(task, { files: s.files, totalFiles: s.totalFiles, bytes: s.bytes, totalBytes: s.totalBytes, skipped: s.skipped, links: s.links, placed: s.placed || s.name, partLeft: s.partLeft || '' });
      if (s.state === 'running') { changed(); continue; }
      return finish(task, s.state, { error: s.errorText, errorName: s.errorName || '' });
    }
  }

  async function runCopy(task, item, batch) {
    const r = await withConflict(batch, item.name, batch.count > 1, 'ask', (conflict) => (task.stopped ? { ok: false, code: 'cancelled', cancel: true } : o.client.copy({ from: item.from, path: item.path, to: task.to, folder: task.folder, conflict })));
    if (r.skip) return finish(task, 'skipped');
    if (r.cancel) return finish(task, 'cancelled');
    if (!r.ok) return fail(task, r);
    task.job = r.id;
    keep();
    if (task.stopped) await o.client.cancel(task.job);
    await watch(task);
  }

  async function runUpload(task, plan, batch) {
    task.totalFiles = plan.files.length; task.totalBytes = plan.bytes;
    const many = plan.files.length + plan.folders.length > 1 || batch.count > 1;
    const made = new Map([['', { path: task.folder, conflict: 'ask' }]]);     // a folder of the plan -> where it is on the target and what a file in it does with a taken name
    let done = 0;
    for (const folder of plan.folders) {
      const cut = folder.lastIndexOf('/'), parent = made.get(cut < 0 ? '' : folder.slice(0, cut)), name = folder.slice(cut + 1);
      if (!parent) continue;                                                 // its parent was skipped
      if (task.stopped) return finish(task, 'cancelled');
      let used = 'ask';
      const r = await withConflict(batch, name, many, parent.conflict, (conflict) => { used = conflict; return o.makeFolder({ connection: task.to, path: parent.path, name, conflict }); });
      if (r.skip) continue;
      if (r.cancel) return finish(task, 'cancelled');
      if (!r.ok) return fail(task, r);
      made.set(folder, { path: r.path || joinPath(parent.path, r.name), conflict: used === 'replace' ? 'replace' : 'ask' });
    }
    for (const f of plan.files) {
      const into = made.get(f.folder);
      if (!into) { task.skipped++; continue; }
      if (task.stopped) return finish(task, 'cancelled');
      const r = await withConflict(batch, f.name, many, into.conflict, (conflict) => o.client.upload({
        conn: task.to, folder: into.path, file: f.file, name: f.name, conflict, signal: task.ctl.signal, onProgress: (sent) => { task.bytes = done + sent; changed(); },
      }));
      if (r.cancel || r.code === 'cancelled') return finish(task, 'cancelled');
      if (r.skip) { task.skipped++; task.totalBytes -= f.file.size; task.totalFiles--; task.bytes = done; changed(); continue; }
      if (!r.ok) return fail(task, r);
      done += f.file.size; task.files++; task.bytes = done; changed();
    }
    finish(task, task.files === 0 && plan.files.length && task.skipped ? 'skipped' : 'done');
  }

  /** One after the other, over all gestures. */
  function queue(task, run) {
    changed();
    const after = chain.then(async () => {
      if (task.stopped) return ended(task) ? undefined : finish(task, 'cancelled');
      task.state = 'running'; changed();
      try { await run(); } catch { if (!ended(task)) finish(task, 'failed'); }
    });
    chain = after.catch(() => {});
    return after.then(() => task);
  }

  return {
    tasks: () => tasks,
    running: () => tasks.filter((x) => !ended(x)).length,
    uploading: () => tasks.some((x) => x.kind === 'upload' && !ended(x)),
    /** Copies the items [{ path, name }] of the computer `from` into a folder of another (or the same); one job each. Resolves with the tasks when all have ended. */
    copy(items, from, to, folder) {
      const batch = { count: items.length, all: null };
      return Promise.all(items.map((item) => { const task = make('copy', item.name, to, folder); return queue(task, () => runCopy(task, { ...item, from }, batch)); }));
    },
    /** Uploads a plan of planUpload() into a folder; one line for all of it. */
    upload(plan, to, folder, name) {
      const task = make('upload', name, to, folder);
      return queue(task, () => runUpload(task, plan, { count: 1, all: null }));
    },
    async cancel(id) {
      const task = tasks.find((x) => x.id === id);
      if (!task || ended(task)) return;
      task.stopped = true; task.ctl.abort();
      if (task.job) await o.client.cancel(task.job);
      else if (task.state === 'waiting') finish(task, 'cancelled');
    },
    remove(id) { const i = tasks.findIndex((x) => x.id === id); if (i >= 0 && ended(tasks[i])) { tasks.splice(i, 1); changed(); } },
    /** The copies that were running when this tab left the page: their lines come back. */
    resume() {
      let kept = [];
      try { kept = JSON.parse(o.store?.getItem(KEPT_KEY) || '[]'); } catch { /* none */ }
      for (const k of Array.isArray(kept) ? kept : []) {
        if (typeof k?.job !== 'string' || typeof k.name !== 'string') continue;
        const task = make('copy', k.name, k.to, k.folder);
        task.job = k.job; task.state = 'running';
        watch(task);
      }
      changed();
    },
  };
}
