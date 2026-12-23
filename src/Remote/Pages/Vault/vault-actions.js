/* =====================================================================
 * What is done with an entry: put into the session (typed without dead keys, vault-type.js) or copied to the device. No DOM: the toasts, the writer of the clipboard and the hook are handed in
 * (node test: tests/frontend/vault/actions.test.mjs).
 * `onSecret(text)` is called, and awaited, BEFORE anything of the vault is typed or copied (a password, a user, a code, a hidden field, a note): the clipboard history keeps such a text out. When it fails,
 * nothing is typed or copied and the person is told: a secret must not end up in the history.
 * Everything copied is taken off the clipboard again after 60 s, at once on lock and when the page goes (vault-clip.js, decision 11 e).
 * ===================================================================== */
import { vt, vtError } from './vault-i18n.js';
import { copyToDevice } from './clipperm.js';
import { typedText } from './vault-type.js';
import { createClipboardGuard } from './vault-clip.js';

/**
 * @param {{session: any, target: {connected: () => boolean, type: (text: string) => Promise<boolean>}, toasts: {flash: Function, code: Function},
 *   onSecret?: (text: string) => any, write?: (text: string) => Promise<{ok: boolean}|undefined>, locked: () => void, done: () => void, answered: () => void, clip?: any}} o
 *   locked: the vault turned out to be locked; done: something went into the session; answered: a password went in.
 */
export function createActions({ session: s, target, toasts, onSecret = async () => {}, write = copyToDevice, locked, done, answered, clip = createClipboardGuard({ write: (text) => write(text) }) }) {
  const flash = (text, kind) => toasts.flash(text, kind);
  function guard() { if (s.touch()) return true; locked(); return false; }

  /** Tells the hook; false when it failed, and then the text must go nowhere. */
  async function announce(text) {
    try { await onSecret(text); return true; } catch { flash(vt('hook_failed'), 'danger'); return false; }
  }
  /** 'ok', 'failed' (the browser refused) or 'stopped' (the hook failed; already said). */
  async function copyText(text) {
    if (!(await announce(text))) return 'stopped';
    const r = await write(text);
    if (r?.ok) clip.wrote(text);
    return r?.ok ? 'ok' : 'failed';
  }
  async function copyField(value, missing) {
    if (!guard()) return;
    if (!value) return flash(vt(missing));
    const r = await copyText(value);
    if (r === 'ok') flash(vt('copied')); else if (r === 'failed') flash(vt('copy_failed'), 'danger');
  }
  const again = (code) => async () => guard() && (await copyText(code)) === 'ok';
  async function copyTotp(item) {
    if (!guard()) return;
    let t;
    try { t = await s.totp(item); } catch (e) { return flash(vtError(e), 'danger'); }
    if (!t) return flash(vt('no_totp'));
    const r = await copyText(t.code);
    if (r === 'ok') toasts.code(vt('copied_totp'), t, again(t.code));
    else if (r === 'failed') toasts.code(vt('copy_failed'), t, again(t.code), 'danger');
  }

  /** Types into the session; false when nothing went in. The text is never kept here. */
  async function typeInto(text) {
    if (!target.connected()) { flash(vt('not_connected'), 'danger'); return false; }
    const typed = typedText(text);                                  // the same check for RDP, VNC and SSH: a control character or too long means nothing is typed
    if (typed === null) { flash(vt('err.type_invalid'), 'danger'); return false; }
    if (!(await announce(typed))) return false;
    let ok = false;
    try { ok = await target.type(typed); } catch (e) { flash(vtError(e), 'danger'); return false; }
    if (!ok) flash(vt('not_connected'), 'danger');
    return ok;
  }
  async function typeUser(item) {
    if (!guard()) return;
    const u = item.login?.username;
    if (!u) return flash(vt('no_user'));
    if (await typeInto(u)) { done(); flash(vt('done_user')); }
  }
  async function typeCode(item) {
    if (!guard()) return;
    let t;
    try { t = await s.totp(item); } catch (e) { return flash(vtError(e), 'danger'); }
    if (!t) return flash(vt('no_totp'));
    if (await typeInto(t.code)) { done(); flash(vt('done_code')); }
  }
  /** The main action: the password into the session, then the current 2FA code to the clipboard with a toast (as the Bitwarden app). */
  async function typePassword(item) {
    if (!guard()) return;
    const pw = item.login?.password;
    if (!pw) return flash(vt('no_password'));
    if (!(await typeInto(pw))) return;
    done(); answered();
    let t = null;
    try { t = await s.totp(item); } catch (e) { return flash(vt('done_typed') + '. ' + vtError(e), 'danger'); }
    if (!t) return flash(vt('done_typed'));
    const r = await copyText(t.code);
    if (r === 'ok') toasts.code(vt('done_typed_totp'), t, again(t.code));
    else toasts.code(vt('done_typed') + '. ' + vt(r === 'failed' ? 'copy_failed' : 'hook_failed'), t, again(t.code), 'danger');
  }
  return { guard, copyField, copyTotp, typeUser, typeCode, typePassword, clip };
}
