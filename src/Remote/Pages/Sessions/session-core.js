/* =====================================================================
 * What both session pages share: the one-time ticket (POST /api/remote/ticket, SEC-04: the header X-Base and the Origin of the page), the frame of the page (toolbar, stage, status
 * line, overlay with its messages) and the form that asks for a login. The login is typed here, sent once with the ticket POST and kept only in the memory of the page (never stored,
 * never written into the address or a log); the answer holds no secret, only the ticket's name. Written new for Remote; the engine and the protocol it speaks are moved from JulOS.
 * ===================================================================== */
import { t } from './i18n.js';
import { bodyMsg } from './i18n-errors.js';

export const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined && text !== null) n.textContent = text; return n; };
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

/** The name of this window's session on the server (8 to 40 letters, digits, - and _: one slot per open window, see SessionRegistry.SlotOf). */
export const newSid = () => (crypto.randomUUID ? crypto.randomUUID().replace(/-/g, '') : String(Math.random()).slice(2) + String(Date.now())).slice(0, 24);

/** The data the server put on the page (SessionPage.cs / TerminalPage.cs). */
export function readSpec(root) {
  const d = root.dataset;
  return { id: d.id, kind: d.kind, name: d.name || '', ask: d.ask === '1', user: d.user || '', domain: d.domain || '', resolution: d.resolution || '', sound: d.sound !== '0', performance: d.performance === '1', program: d.program || 'shell' };
}

/**
 * Asks the server for the ticket of a connection. Returns { ok, status, data, message }: on a refusal the message is the text of the error's code (bodyMsg), a missing server is told as such.
 * 401 is its own case (the session of the person ended: the page leaves), so the caller can tell it from a refusal of this connection.
 */
export async function postTicket(body) {
  try {
    const resp = await fetch('/api/remote/ticket', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Base': '1' }, signal: AbortSignal.timeout(10000), body: JSON.stringify(body) });
    const data = await resp.json().catch(() => ({}));
    if (resp.ok) return { ok: true, status: resp.status, data };
    return { ok: false, status: resp.status, data, code: data && data.error, message: resp.status === 401 ? t('rs.js.session_ended') : bodyMsg(data, resp.status) };
  } catch (e) {
    return { ok: false, status: 0, data: {}, message: e && (e.name === 'TimeoutError' || e.name === 'TypeError') ? t('app.errNoServer') : String(e && e.message || e) };
  }
}

/** Fetches JSON from one of the app's own doors with the headers of a script (SEC-04); the answer is { ok, status, data }. */
export async function door(method, path, body) {
  try {
    const resp = await fetch(path, { method, headers: { 'Content-Type': 'application/json', 'X-Base': '1' }, signal: AbortSignal.timeout(10000), body: body ? JSON.stringify(body) : undefined });
    const data = resp.status === 204 ? {} : await resp.json().catch(() => ({}));
    return { ok: resp.ok, status: resp.status, data };
  } catch { return { ok: false, status: 0, data: {} }; }
}

/**
 * The frame: toolbar (buttons the page adds), the stage, the status line and an overlay for the state of the connection. Returns the parts and small helpers; the page fills them.
 * Everything a person reads is set with textContent (SEC-05).
 */
export function buildFrame(root) {
  const bar = el('div', 'rs-bar'); bar.setAttribute('role', 'toolbar'); bar.setAttribute('aria-label', t('rs.js.toolbar'));
  const stage = el('div', 'rs-stage'); stage.tabIndex = 0;
  const status = el('div', 'rs-status');
  const overlay = el('div', 'rs-overlay'); overlay.hidden = true; overlay.setAttribute('role', 'status');
  const panel = el('div', 'rs-panel'); panel.hidden = true;
  const view = el('div', 'rs-view');       // the wrapper of the picture: margins, pan and zoom of the view go here, the scale of the picture stays on the display inside
  const dock = el('div', 'rs-dock');      // a phone: the key rows live here, under the picture
  root.replaceChildren(bar, stage, dock, status, panel);
  stage.append(view, overlay);
  document.documentElement.classList.add('rs-live');            // the page works with script: the first state without it is hidden (PAGE-01)
  const api = {
    bar, stage, view, dock, status, overlay, panel,
    button(label, onClick, { icon = '', wide = false, pressed } = {}) {
      const b = el('button', 'rs-btn' + (wide ? ' wide' : ''), label); b.type = 'button'; b.title = label;
      if (icon) b.dataset.icon = icon;
      if (pressed !== undefined) b.setAttribute('aria-pressed', String(pressed));
      b.addEventListener('pointerdown', (e) => e.preventDefault());       // a button never takes the focus from the remote keyboard
      b.addEventListener('click', onClick);
      bar.append(b); return b;
    },
    /** Shows a message over the stage with the buttons it offers ([{label, run, primary}]); no buttons: a plain wait. */
    message(text, buttons = [], busy = false) {
      overlay.replaceChildren();
      overlay.hidden = false; overlay.classList.toggle('busy', busy);
      overlay.append(el('p', 'rs-msg', text));
      if (buttons.length) { const row = el('div', 'rs-actions'); for (const b of buttons) { const n = el('button', 'rs-btn' + (b.primary ? ' primary' : ''), b.label); n.type = 'button'; n.addEventListener('click', b.run); row.append(n); } overlay.append(row); }
    },
    hideMessage() { overlay.hidden = true; overlay.replaceChildren(); },
    /** A panel over the bottom of the stage (keys, clipboard); the same panel closes before another opens. */
    openPanel(content, onClose) { api.closePanel(); panel.hidden = false; panel.replaceChildren(content); api.onPanelClose = onClose; },
    closePanel() { panel.hidden = true; panel.replaceChildren(); const f = api.onPanelClose; api.onPanelClose = null; if (f) f(); },
    panelOpen: () => !panel.hidden,
  };
  return api;
}

/**
 * The form that asks for a login (a connection that asks each time, or after the target refused the stored one). Fields: user (kinds that have one), password, domain (RDP).
 * onSubmit({ password, username, domain }); onCancel(). The password field is never filled in by script and cleared when the form goes.
 */
export function loginForm(frame, { kind, user = '', domain = '', error = '', withUser = true, onSubmit, onCancel }) {
  const form = el('form', 'rs-login');
  form.autocomplete = 'off';
  form.append(el('h2', '', t('rs.js.login_title')));
  if (error) form.append(el('p', 'rs-msg err', error));
  const field = (name, label, type, value, auto) => { const l = el('label', 'rs-field'); l.append(el('span', '', label)); const i = el('input'); i.name = name; i.type = type; i.value = value; i.autocomplete = auto; i.spellcheck = false; i.autocapitalize = 'none'; l.append(i); form.append(l); return i; };
  const u = withUser ? field('username', t('rs.js.login_user'), 'text', user, 'off') : null;
  const d = kind === 'rdp' ? field('domain', t('rs.js.login_domain'), 'text', domain, 'off') : null;
  const p = field('password', t('rs.js.login_password'), 'password', '', 'off');
  const row = el('div', 'rs-actions');
  const cancel = el('button', 'rs-btn', t('rs.js.cancel')); cancel.type = 'button';
  const go = el('button', 'rs-btn primary', t('rs.js.connect')); go.type = 'submit';
  row.append(cancel, go); form.append(row);
  form.addEventListener('submit', (e) => { e.preventDefault(); const out = { password: p.value, username: u ? u.value.trim() : undefined, domain: d ? d.value.trim() : undefined }; p.value = ''; onSubmit(out); });
  cancel.addEventListener('click', () => { p.value = ''; onCancel(); });
  frame.overlay.replaceChildren(form); frame.overlay.hidden = false; frame.overlay.classList.remove('busy');
  (kind === 'vnc' || (u && !u.value) ? (u || p) : p).focus();
}

/** The warning about a changed fingerprint (host key or certificate): both values, and the choice to trust the new one for this connection. onTrust(fingerprint). */
export function trustWarning(frame, { title, text, before, now, hint, trustLabel, onTrust, onCancel }) {
  const box = el('div', 'rs-trust'); box.setAttribute('role', 'alertdialog');
  box.append(el('h2', '', title), el('p', '', text));
  for (const [label, value] of [[t('rs.js.fp_before'), before], [t('rs.js.fp_now'), now]]) { const r = el('p', 'fp'); r.append(el('span', '', label), el('code', '', value || '-')); box.append(r); }
  box.append(el('p', 'hint', hint));
  const row = el('div', 'rs-actions');
  const cancel = el('button', 'rs-btn primary', t('rs.js.cancel')); cancel.type = 'button'; cancel.addEventListener('click', onCancel);
  const trust = el('button', 'rs-btn danger', trustLabel); trust.type = 'button'; trust.addEventListener('click', () => onTrust(now));
  row.append(cancel, trust); box.append(row);
  frame.overlay.replaceChildren(box); frame.overlay.hidden = false; frame.overlay.classList.remove('busy');
  cancel.focus();
}

/**
 * A question on a sheet (a native dialog, modal): a title, a text, optional lines (a list) and two buttons. Resolves true on the yes. Everything is set with textContent (SEC-05).
 */
export function confirmSheet({ title, text = '', lines = [], yes, no }) {
  return new Promise((resolve) => {
    const d = el('dialog', 'rs-sheet'); let answer = false;
    const row = el('div', 'rs-actions');
    const ok = el('button', 'rs-btn primary', yes), cancel = el('button', 'rs-btn', no);
    ok.type = cancel.type = 'button';
    ok.addEventListener('click', () => { answer = true; d.close(); }); cancel.addEventListener('click', () => d.close());
    row.append(ok, cancel);
    d.append(el('h2', '', title));
    if (text) d.append(el('p', '', text));
    if (lines.length) { const ul = el('ul', 'rs-list'); for (const l of lines.slice(0, 12)) ul.append(el('li', '', l)); if (lines.length > 12) ul.append(el('li', '', '…')); d.append(ul); }
    d.append(row);
    d.addEventListener('close', () => { d.remove(); resolve(answer); });
    document.body.append(d); d.showModal();
  });
}
