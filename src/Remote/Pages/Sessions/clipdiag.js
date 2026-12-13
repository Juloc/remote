/* =====================================================================
 * The clipboard check of a session (JulOS 0.37, clipdiag.js), in words: is the machine's clipboard channel there, what did the browser allow, what went in each direction and when, and the last problem. It holds
 * only direction, time and length (characters), never the content. The server's events are message 15 (stream.js onclipnote); the browser's answer to "put the text away" comes from copyToDevice (clipperm.js).
 * Pure logic (tests/frontend/session/clipdiag.test.mjs); diag-sheet.js shows the lines.
 * ===================================================================== */
import { t } from './i18n.js';
import { beforeReadHint, deniedHint } from './clipperm.js';

/** The kinds of message 15 (the order of ClipNote on the server). */
export const NOTE = { status: 0, textFromVm: 1, textFromVmLost: 2, textFetchedByVm: 3, textTooLong: 4, textFromVmTooLong: 5, textWaiting: 6, listRefused: 7, listAccepted: 8 };
/** How long the machine may take to report the channel after connecting before the check calls it missing. */
export const CHANNEL_WAIT_MS = 8000;

/** "12 s ago", "3 min ago", "2 h ago" */
export function ago(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return t('rs.js.cd_ago_s', { n: s });
  if (s < 3600) return t('rs.js.cd_ago_m', { n: Math.round(s / 60) });
  return t('rs.js.cd_ago_h', { n: Math.round(s / 3600) });
}

export class ClipDiag {
  constructor(now = () => Date.now()) {
    this.now = now; this.startedAt = now();
    this.ready = null; this.files = false;       // null: nothing heard yet
    this.fromVm = null;                          // { at, chars, outcome: 'stored' | 'denied' | 'nofocus' | 'insecure' | 'unsupported' | 'error' }
    this.toVm = null;                            // { at, chars, result: 'sent' | 'offline' | 'tooLong' | 'empty', fetchedAt }
    this.error = null;                           // { at, key }
  }
  /** A new connection: the channel must report again. */
  connected() { this.startedAt = this.now(); this.ready = null; this.files = false; }
  /** Message 15: { ready, files, note }. */
  serverNote(n) {
    this.ready = !!n.ready; this.files = !!n.files;
    const at = this.now();
    if (n.note === NOTE.textFetchedByVm && this.toVm) this.toVm.fetchedAt = at;
    else if (n.note === NOTE.textFromVmLost) this.fail('rs.js.cd_err_vm_no_text');
    else if (n.note === NOTE.textTooLong || n.note === NOTE.textFromVmTooLong) this.fail('rs.js.cd_err_too_long');
    else if (n.note === NOTE.listRefused) this.fail('rs.js.cd_err_list_refused');
  }
  /** Text from the machine arrived; r is the answer of copyToDevice. */
  vmText(chars, r) {
    const outcome = r && r.ok ? 'stored' : (r && r.reason) || 'error';
    this.fromVm = { at: this.now(), chars, outcome };
    if (outcome !== 'stored') this.fail('rs.js.cd_err_browser_' + (['denied', 'nofocus', 'insecure', 'unsupported'].includes(outcome) ? outcome : 'error'));
  }
  /** Text went to the machine (result: the answer of sendClipboardText). */
  sentText(chars, result) {
    this.toVm = { at: this.now(), chars, result, fetchedAt: 0 };
    if (result === 'offline') this.fail('rs.js.cd_err_offline'); else if (result === 'tooLong') this.fail('rs.js.cd_err_too_long');
  }
  fail(key) { this.error = { at: this.now(), key }; }

  /** The lines: [{ id, ok: true | false | null, text }]. env: { perm: queryState() result or null, kind } */
  lines(env = {}) {
    const now = this.now(), out = [], perm = env.perm || null, secure = perm ? perm.secure : true;
    if (this.ready === true) out.push({ id: 'channel', ok: true, text: t(this.files ? 'rs.js.cd_channel_files' : 'rs.js.cd_channel_ready') });
    else if (this.ready === false || now - this.startedAt > CHANNEL_WAIT_MS) out.push({ id: 'channel', ok: false, text: t('rs.js.cd_channel_missing') });
    else out.push({ id: 'channel', ok: null, text: t('rs.js.cd_channel_waiting') });
    const word = (v) => t('rs.js.cd_p_' + (v || 'unknown'));
    const denied = !!perm && (perm.read === 'denied' || perm.write === 'denied');
    out.push({ id: 'browser', ok: secure && !denied, text: t('rs.js.cd_browser', { ctx: t(secure ? 'rs.js.cd_secure' : 'rs.js.cd_insecure'), read: perm ? word(perm.read) : '?', write: perm ? word(perm.write) : '?' }) });
    if (perm) {
      const key = beforeReadHint(perm, env.kind) || (perm.write === 'denied' ? deniedHint(env.kind) : '');
      if (key) out.push({ id: 'hint', ok: denied || !secure ? false : null, text: t(key) });
    }
    const f = this.fromVm;
    if (!f) out.push({ id: 'from', ok: null, text: t('rs.js.cd_from_none') });
    else out.push({ id: 'from', ok: f.outcome === 'stored', text: t(f.outcome === 'stored' ? 'rs.js.cd_from_stored' : 'rs.js.cd_from_failed', { when: ago(now - f.at), n: f.chars }) });
    const o = this.toVm;
    if (!o) out.push({ id: 'to', ok: null, text: t('rs.js.cd_to_none') });
    else if (o.result !== 'sent') out.push({ id: 'to', ok: false, text: t('rs.js.cd_to_failed', { when: ago(now - o.at), n: o.chars }) });
    else if (o.fetchedAt) out.push({ id: 'to', ok: true, text: t('rs.js.cd_to_fetched', { when: ago(now - o.at), n: o.chars }) });
    else out.push({ id: 'to', ok: null, text: t('rs.js.cd_to_waiting', { when: ago(now - o.at), n: o.chars }) });
    if (this.error) out.push({ id: 'error', ok: false, text: t('rs.js.cd_last_error', { when: ago(now - this.error.at), what: t(this.error.key) }) });
    else out.push({ id: 'error', ok: true, text: t('rs.js.cd_no_error') });
    return out;
  }
}
