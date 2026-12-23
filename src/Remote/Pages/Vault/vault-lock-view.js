/* The locked vault, one calm view per case: the PIN pad (with the fingerprint as a button when set up), or the master password (the first time with the e-mail), and the code of a login in two steps.
 * "Anders entsperren" leads from one to the other. Every text is set with textContent (SEC-05). */
import { vt } from './vault-i18n.js';
import { el, icon, link } from './vault-icons.js';
import { MASTER_FIELD, noSave } from './vault-fields.js';
import { pinAfter } from './vault-phone-logic.js';
import { PIN_KEYS, PIN_MIN } from './vault-ui-logic.js';

export function lockView(ctx) {
  return ctx.state.step !== 'code' && ctx.state.mode === 'quick' ? quickView(ctx) : formView(ctx);
}

function error(state) { const err = el('p', 'vt-err', state.error); err.setAttribute('role', 'alert'); return err; }

function other(ctx, mode) {
  const { state } = ctx;
  const b = link(vt('other_unlock'), () => { state.mode = mode; state.error = ''; ctx.pin.set(''); ctx.rerender(); ctx.focusLocked(); });
  b.dataset.f = 'other';
  return b;
}

/** The PIN pad and the fingerprint. A keyboard types into the pad too: digits, backspace, enter. */
function quickView(ctx) {
  const { s, state } = ctx;
  const box = el('div', 'vt-pin');
  const account = s.email ? vt('account', { email: s.email, server: ctx.server }) : ctx.server;
  box.append(el('h3', 'vt-title', vt('unlock_title')), el('p', 'vt-sub', account));
  const out = [box];
  if (s.pinAvailable()) {
    const dots = el('div', 'vt-dots'); dots.setAttribute('role', 'status');
    const go = el('button', 'vt-btn vt-primary', state.busy ? vt('unlocking') : vt('unlock')); go.type = 'button'; go.dataset.f = 'go';
    const paint = () => {
      const n = ctx.pin.get().length;
      const marks = [];
      for (let i = 0; i < Math.max(PIN_MIN, n); i++) marks.push(el('span', 'vt-dot' + (i < n ? ' on' : '')));
      dots.replaceChildren(...marks);
      dots.setAttribute('aria-label', vt('pin_count', { n }));
      go.disabled = state.busy || n < PIN_MIN;
    };
    const submit = () => { if (state.busy || ctx.pin.get().length < PIN_MIN) return; const pin = ctx.pin.get(); ctx.pin.set(''); ctx.run(() => s.unlockWithPin(pin)); };
    const err = error(state);
    const press = (key) => { ctx.pin.set(pinAfter(ctx.pin.get(), key)); state.error = ''; err.textContent = ''; paint(); };
    const pad = el('div', 'vt-pad');
    for (const key of PIN_KEYS) {
      if (!key) { pad.append(el('span')); continue; }
      const b = el('button', 'vt-key', key === 'back' ? '' : key); b.type = 'button'; b.dataset.f = 'pin:' + key; b.disabled = state.busy;
      if (key === 'back') { b.setAttribute('aria-label', vt('p_delete')); b.title = vt('p_delete'); b.append(icon('backspace')); }
      b.addEventListener('pointerdown', (e) => e.preventDefault());
      b.addEventListener('click', () => press(key));
      pad.append(b);
    }
    go.addEventListener('click', submit);
    ctx.keys((e) => {
      if (/^\d$/.test(e.key)) press(e.key);
      else if (e.key === 'Backspace') press('back');
      else if (e.key === 'Enter' && e.target?.tagName !== 'BUTTON') submit();            // Enter on a button presses that button
      else return;
      e.preventDefault();
    });
    paint();
    box.append(el('p', 'vt-hint', vt('pin_hint')), dots, err, pad, go);
  } else box.append(error(state));
  if (s.biometricAvailable()) {
    const bio = el('button', 'vt-btn', vt('bio')); bio.type = 'button'; bio.dataset.f = 'bio'; bio.disabled = state.busy;
    bio.addEventListener('click', () => ctx.run(() => s.unlockWithBiometric()));
    box.append(bio);
  }
  box.append(other(ctx, 'master'));
  return out;
}

function formView(ctx) {
  const { s, state } = ctx;
  const form = el('form', 'vt-form'); form.setAttribute('novalidate', '');
  form.append(el('h3', 'vt-title', vt('unlock_title')));
  form.append(el('p', 'vt-sub', s.email ? vt('account', { email: s.email, server: ctx.server }) : ctx.server));
  const fields = {};
  const field = (name, label, type, auto, extra) => {
    const l = el('label', 'vt-field'); l.append(el('span', '', label));
    const i = el('input'); i.name = name; i.type = type; i.autocomplete = auto; i.spellcheck = false; i.autocapitalize = 'none';
    if (extra) Object.assign(i, extra);
    if (type === 'password') noSave(i);                                  // the master password is not for the browser's password store
    i.disabled = state.busy;
    l.append(i); form.append(l); fields[name] = i;
  };
  if (state.step === 'code') {
    form.append(el('p', 'vt-hint', state.provider === 1 ? vt('code_mail_hint') : vt('code_hint')));
    field('code', vt('code'), 'text', 'one-time-code', { inputMode: 'numeric' });
  } else {
    if (!s.email) field('email', vt('email'), 'email', 'off');
    field(MASTER_FIELD.name, vt('master'), 'password', 'off', { id: MASTER_FIELD.id });
  }
  form.append(error(state));
  const go = el('button', 'vt-btn vt-primary', state.busy ? vt('unlocking') : vt('unlock')); go.type = 'submit'; go.dataset.f = 'go'; go.disabled = state.busy;
  form.append(go);
  if (state.step === 'login' && (s.pinAvailable() || s.biometricAvailable())) form.append(other(ctx, 'quick'));
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (state.busy) return;
    const v = (n) => fields[n]?.value ?? '';
    if (state.step === 'code') return ctx.run(() => s.unlockTwoFactor({ token: v('code') }));
    return ctx.run(() => s.unlock({ email: s.email || v('email'), password: v(MASTER_FIELD.name) }));
  });
  return [form];
}
