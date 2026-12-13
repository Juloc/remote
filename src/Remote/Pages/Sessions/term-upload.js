/* =====================================================================
 * Terminal: put files and pictures on the host (docs/CLIPBOARD.md of JulOS, "Terminal"). The files go over the terminal's own socket (messages 6 to 9 of SshProtocol) and the server writes them with SFTP on the login of
 * this session: one file at a time, first under a temporary name, then renamed. Moved from JulOS (term-upload.js); there the files app did the work, here the session does. The folder comes from the terminal (OSC 7) or is empty
 * (the home folder of the user); the server checks it again, as the name and the size. The setting "remote.terminal_upload" must be on (else the answer is "off").
 * Result of upload(): the absolute paths as the server names them, or null when nothing or not everything went up.
 * ===================================================================== */
import { t } from './i18n.js';
import { confirmSheet, door } from './session-core.js';
import { proveStepUp } from './term-stepup.js';
import { planNames } from './term-paste.js';
import { fmtSize } from './clip-send.js';

const TO = { begin: 6, chunk: 7, end: 8, cancel: 9 };
export const MAX_FILES = 100, MAX_BYTES = 2 * 1024 ** 3, CHUNK = 48 * 1024, HIGH = 512 * 1024;
const enc = new TextEncoder();
const idMessage = (kind, id, payload) => { const m = new Uint8Array(5 + (payload ? payload.length : 0)); m[0] = kind; new DataView(m.buffer).setUint32(1, id); if (payload) m.set(payload, 5); return m; };

/**
 * @param {{view: any, say: (text:string)=>void, door?: Function, openTab?: (url:string)=>void}} o  view: the TerminalView (sendFileMessage, ws); the page passes the results of the server to results(info). The step-up (AUTH-15): see term-stepup.js.
 */
export function createUploader(o) {
  const say = (text) => o.say(text);
  const view = { sendFileMessage: (...a) => o.view.sendFileMessage(...a), get ws() { return o.view.ws; } };
  let nextId = 1, waiting = null, busy = false;
  const call = o.door || door, openTab = o.openTab || ((url) => window.open(url, '_blank', 'noopener'));
  const cancel = () => t('rs.js.keyrows.cancel');
  /** The person's confirmation (the base's step-up) must stand for the next file: the service declares it, the confirm page of the base takes the press. 'ok' or why not (the person was told). */
  async function proof() {
    const r = await proveStepUp({
      call: () => call('POST', '/api/remote/terminal-upload', {}),
      ask: () => confirmSheet({ title: t('rs.js.up.step_title'), text: t('rs.js.up.step_text'), yes: t('rs.js.up.step_open'), no: cancel() }),
      open: openTab,
      done: () => confirmSheet({ title: t('rs.js.up.step_wait_title'), text: t('rs.js.up.step_wait_text'), yes: t('rs.js.up.step_continue'), no: cancel() }),
      say: () => say(t('rs.js.up.step_failed')),
    });
    if (r === 'off') say(t('rs.js.up.err_off'));
    return r;
  }
  const results = (info) => { if (waiting && waiting.id === info.id) { const w = waiting; waiting = null; w.resolve(info); } };

  /** One file; resolves { ok, path } or { ok: false, code }. */
  async function putOne(file, name, dir, overwrite, progress, signal) {
    const id = nextId++;
    const answer = new Promise((resolve) => { waiting = { id, resolve }; });
    let early = null; answer.then((r) => { early = r; });
    view.sendFileMessage(TO.begin, enc.encode(JSON.stringify({ id, dir, name, size: file.size, overwrite })));
    for (let at = 0; at < file.size && !early; at += CHUNK) {
      if (signal.aborted) { view.sendFileMessage(TO.cancel, null, id); waiting = null; return { ok: false, code: 'cancelled' }; }
      while (view.ws && view.ws.bufferedAmount > HIGH && !early) await new Promise((r) => setTimeout(r, 20));
      if ((at / CHUNK) % 8 === 0) await new Promise((r) => setTimeout(r, 0));          // let the socket deliver an early answer (exists, off)
      if (early) break;
      view.sendFileMessage(TO.chunk, new Uint8Array(await file.slice(at, at + CHUNK).arrayBuffer()), id);
      progress(Math.min(at + CHUNK, file.size));
    }
    if (!early) view.sendFileMessage(TO.end, null, id);
    const r = await Promise.race([answer, new Promise((res) => setTimeout(() => res({ id, ok: 0, code: 'failed' }), 60000))]);
    if (waiting && waiting.id === id) waiting = null;
    return r.ok ? { ok: true, path: r.path } : { ok: false, code: r.code };
  }

  async function upload(files, { dir = '' } = {}) {
    if (busy || !files.length) return null;
    if (files.length > MAX_FILES) { say(t('rs.js.up.too_many', { max: MAX_FILES })); return null; }
    if (files.some((f) => f.size > MAX_BYTES)) { say(t('rs.js.up.too_big', { max: fmtSize(MAX_BYTES) })); return null; }
    const plan = planNames(files);
    const yes = await confirmSheet({
      title: t('rs.js.up.title'), text: t('rs.js.up.where', { dir: dir || t('rs.js.up.home') }),
      lines: plan.map((p) => `${p.name} (${fmtSize(p.file.size)})`), yes: t('rs.js.up.put'), no: t('rs.js.keyrows.cancel'),
    });
    if (!yes) return null;
    if ((await proof()) !== 'ok') return null;           // the confirmation of the person (AUTH-15) before the first byte
    busy = true;
    const ctl = new AbortController(), done = [];
    const stop = () => ctl.abort();
    addEventListener('pagehide', stop, { once: true });
    try {
      for (let i = 0; i < plan.length && !ctl.signal.aborted; i++) {
        const { file, name } = plan[i], tag = `${name} (${i + 1}/${plan.length})`;
        say(tag);
        const progress = (n) => say(`${tag} · ${Math.round(100 * n / Math.max(1, file.size))} %`);
        if (i > 0 && (await proof()) !== 'ok') return null;       // the confirmation stands for five minutes only: a long upload asks again before the next file
        let r = await putOne(file, name, dir, false, progress, ctl.signal);
        if (!r.ok && r.code === 'stepup') { if ((await proof()) !== 'ok') return null; r = await putOne(file, name, dir, false, progress, ctl.signal); }          // the relay asked base and found none: confirm, once more
        if (!r.ok && r.code === 'exists') {
          if (!(await confirmSheet({ title: t('rs.js.up.replace', { name }), text: t('rs.js.up.replace_text'), yes: t('rs.js.up.replace_yes'), no: t('rs.js.keyrows.cancel') }))) return null;
          r = await putOne(file, name, dir, true, progress, ctl.signal);
        }
        if (!r.ok) { say(t('rs.js.up.err_' + (['off', 'stepup', 'busy', 'bad_dir', 'bad_name', 'too_large', 'exists'].includes(r.code) ? r.code : 'failed'), { name })); return null; }
        done.push(r.path);
      }
    } finally { busy = false; removeEventListener('pagehide', stop); }
    say(t('rs.js.up.done', { n: done.length }));
    return done;
  }
  return { upload, results };
}
