/* =====================================================================
 * What both session pages share: the one-time ticket (POST /api/remote/ticket, SEC-04: the header X-Base and the Origin of the page), the form that asks for a login. The login is typed here, sent once with the ticket POST and kept only in the memory of the page (never stored,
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
  return { id: d.id, kind: d.kind, name: d.name || '', ask: d.ask === '1', user: d.user || '', domain: d.domain || '', resolution: d.resolution || '', layout: d.layout || 'de', us: d.us === '1', notes: d.notes || '', settings: d.settings === '1', sound: d.sound !== '0', performance: d.performance === '1', program: d.program || 'shell', workDir: d.workDir || '', machine: d.machine === '1', colour: d.colour || '', label: d.label || '' };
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

/** Fetches JSON from one of the app's own doors with the headers of a script (SEC-04); the answer is { ok, status, data }. keepalive: the request outlives a page that goes. */
export async function door(method, path, body, { keepalive = false } = {}) {
  try {
    const resp = await fetch(path, { method, keepalive, headers: { 'Content-Type': 'application/json', 'X-Base': '1' }, signal: AbortSignal.timeout(10000), body: body ? JSON.stringify(body) : undefined });
    const data = resp.status === 204 ? {} : await resp.json().catch(() => ({}));
    return { ok: resp.ok, status: resp.status, data };
  } catch { return { ok: false, status: 0, data: {} }; }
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
  (u && !u.value ? u : p).focus();
}

/** The warning about a changed fingerprint (host key or certificate): both values, and the choice to trust the new one for this connection. onTrust(fingerprint). */
export function trustWarning(frame, { title, text, before, now, hint, trustLabel, onTrust, onCancel }) {
  const box = el('div', 'rs-trust'); box.setAttribute('role', 'alertdialog');
  box.append(el('h2', '', title), el('p', '', text));
  for (const [label, value] of [[t('rs.js.fp_before'), before], [t('rs.js.fp_now'), now]]) { if (!value) continue;          /* nothing was known before: no empty line */ const r = el('p', 'fp'); r.append(el('span', '', label), el('code', '', value || '-')); box.append(r); }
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

/** The code of a machine that lies in the server's own networks (decision 24). */
export const OWN_NETWORK = 521;
/** "Allow this machine", for whoever may change the installation: the button of that message, or nothing. Afterwards the caller connects again. */
export function allowButton(spec, say, again) {
  if (!spec.settings) return [];
  return [{ label: t('rs.js.allow_target'), primary: true, run: async () => {
    const r = await door('POST', '/api/remote/allow-target', { connection: spec.id });
    if (r.ok) again(); else say(t(r.data && r.data.error === 'session.never_allowed' ? 'rs.err.session.never_allowed' : 'rs.js.set_failed'));
  } }];
}
