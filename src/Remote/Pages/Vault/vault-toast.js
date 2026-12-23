/* The toasts of the vault: a short word after something was done, and the running 2FA code after a password was typed. Every text is set with textContent (SEC-05); the code stays in a closure, never in a data
 * attribute a script or an extension could read. */
import { vt } from './vault-i18n.js';
import { el, iconButton } from './vault-icons.js';
import { spaced } from './vault-ui-logic.js';

export function createToasts({ root, stage, phone }) {
  let box = null, timer = 0, tick = null;
  function end() { box?.remove(); box = null; clearTimeout(timer); clearInterval(tick); tick = null; }
  function open(kind) {
    end();
    box = el('div', 'vt-toasts');
    if (phone() && stage) { box.classList.add('top'); box.style.top = Math.max(0, Math.round(stage.getBoundingClientRect().top - root.getBoundingClientRect().top)) + 8 + 'px'; }
    const t = el('div', 'toast vt-toast' + (kind ? ' ' + kind : '')); t.setAttribute('role', 'status');
    box.append(t); root.append(box);
    return t;
  }
  function flash(text, kind) {
    const body = el('div', 'toast-text'); body.append(el('div', 'vt-toast-line', text));
    open(kind).append(body);
    timer = setTimeout(end, 4000);
  }
  /** "Passwort eingesetzt. 2FA-Code kopiert", the code, the seconds it is valid, an icon to copy it again (`again` answers whether it was copied). Gone when the code is. */
  function code(text, first, again, kind) {
    const t = open(kind);
    const body = el('div', 'toast-text');
    const line = el('div', 'vt-toast-line', text), sub = el('div', 'vt-toast-sub');
    body.append(line, sub);
    const codeEl = el('div', 'vt-toast-code', spaced(first.code));
    t.append(body, codeEl, iconButton('copy', vt('copy_again'), async () => { if (await again()) line.textContent = vt('copied_totp'); }));
    const until = Date.now() + first.secondsLeft * 1000;
    const paint = () => {
      const left = Math.ceil((until - Date.now()) / 1000);
      if (left <= 0) { end(); return; }
      sub.textContent = vt('valid_for', { s: left });
    };
    paint();
    tick = setInterval(paint, 1000);
  }
  return { flash, code, end };
}
