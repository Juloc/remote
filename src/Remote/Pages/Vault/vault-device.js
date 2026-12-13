/* =====================================================================
 * The settings of the vault on this device (card "Tresor auf diesem Gerät" on /settings): the lock time, the PIN, the fingerprint (WebAuthn PRF), and "forget this device". They live in this browser (lock.js,
 * decision 9), never on the server, which is why the card needs script. PIN and fingerprint can only be set up while the vault is open (the key they wrap comes from the open session), so a locked
 * vault says so. Everything a person reads is set with textContent (SEC-05) and comes from #vt-texts (I18N-01).
 * ===================================================================== */
import { VaultSession } from './vault-session.js';
import { vt, vtError } from './vault-i18n.js';
import { el } from './vault-icons.js';
import { noSave } from './vault-fields.js';

const TIMES = [[1, 't_1'], [15, 't_15'], [60, 't_60'], ['browser', 't_browser'], ['never', 't_never']];

export async function buildDevice(root, session = new VaultSession({ baseUrl: root.dataset.vault, person: root.dataset.vaultPerson || '' })) {
  document.querySelectorAll('.vt-needs-script').forEach((n) => { n.hidden = true; });
  root.hidden = false;
  await session.init({ background: false });
  paint();

  function paint(message = '', bad = false) {
    const st = session.deviceState();
    const rows = [];
    rows.push(el('p', 'vt-state', !st.email ? vt('dev.not_set_up') : st.unlocked ? vt('dev.state_open', { n: st.count }) : vt('dev.state_locked')));

    // lock time
    const seg = el('div', 'field');
    seg.append(el('span', 'field-label', vt('dev.lock_after')));
    const group = el('div', 'mini'); group.setAttribute('role', 'radiogroup'); group.setAttribute('aria-label', vt('dev.lock_after'));
    group.append(el('span', 'thumb'));
    group.lastChild.setAttribute('aria-hidden', 'true');
    for (const [value, key] of TIMES) {
      const l = el('label');
      const i = el('input'); i.type = 'radio'; i.name = 'vt-lock'; i.value = String(value); i.checked = st.settings.timeoutMinutes === value;
      i.addEventListener('change', async () => { await session.setLockTime(value); paint(vt('dev.saved')); });
      l.append(i, el('span', '', vt('dev.' + key)));
      group.append(l);
    }
    seg.append(group);
    rows.push(seg);

    // PIN and fingerprint
    const unlock = el('div', 'vt-device-row');
    unlock.append(el('span', 'field-label', vt('dev.unlock_with')));
    const pin = toggle(vt('dev.pin'), st.settings.pin, async (on, box) => {
      if (!on) { session.disablePin(); return paint(vt('dev.saved')); }
      if (!session.unlocked) { box.checked = false; return paint(vt('dev.state_locked'), true); }
      askPin();
    });
    const bio = toggle(vt('dev.bio'), st.settings.biometric, async (on, box) => {
      if (!on) { session.disableBiometric(); return paint(vt('dev.saved')); }
      if (!session.unlocked) { box.checked = false; return paint(vt('dev.state_locked'), true); }
      try { await session.enableBiometric(); paint(vt('dev.saved')); } catch (e) { box.checked = false; paint(vtError(e), true); }
    });
    unlock.append(pin, bio, el('p', 'field-hint', vt('dev.restart')));
    rows.push(unlock);

    // forget
    const forget = el('div', 'vt-device-row');
    const fb = el('button', 'btn dgo ghost', vt('dev.forget')); fb.type = 'button';
    let armed = false;
    fb.addEventListener('click', async () => {
      if (!armed) { armed = true; fb.textContent = vt('dev.forget_ask'); return; }
      await session.forgetDevice();
      paint(vt('dev.forgotten'));
    });
    forget.append(fb, el('p', 'field-hint', vt('dev.forget_hint')));
    rows.push(forget);

    if (message) { const m = el('p', bad ? 'vt-err' : 'vt-state', message); m.setAttribute('role', bad ? 'alert' : 'status'); rows.push(m); }
    root.replaceChildren(...rows);
  }

  function toggle(label, on, change) {
    const l = el('label', 'switch reverse');
    const i = el('input'); i.type = 'checkbox'; i.setAttribute('role', 'switch'); i.checked = on;
    i.addEventListener('change', () => change(i.checked, i));
    const tx = el('span', 'switch-text'); tx.append(el('span', '', label));
    l.append(i, el('span', 'sw'), tx);
    return l;
  }

  /** The dialog that asks for the PIN twice; the PIN goes only to lock.js (it wraps the key of the open session with it, 600000 rounds). */
  function askPin() {
    const d = el('dialog', 'vt-dialog');
    const f = el('form'); f.method = 'dialog';
    f.append(el('h2', '', vt('dev.pin_title')));
    const mk = (name, label) => { const l = el('label', 'vt-field'); l.append(el('span', '', label)); const i = el('input'); i.name = name; i.type = 'password'; i.inputMode = 'numeric'; i.maxLength = 8; noSave(i); l.append(i); f.append(l); return i; };
    const a = mk('pin', vt('dev.pin_new'));
    const b = mk('pin2', vt('dev.pin_repeat'));
    const err = el('p', 'vt-err'); err.setAttribute('role', 'alert'); f.append(err);
    const row = el('div', 'vt-actions');
    const cancel = el('button', 'btn ghost', vt('dev.cancel')); cancel.type = 'button';
    const save = el('button', 'btn go', vt('dev.save')); save.type = 'submit';
    row.append(cancel, save); f.append(row); d.append(f);
    cancel.addEventListener('click', () => d.close());
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (a.value !== b.value) { err.textContent = vt('dev.pin_mismatch'); return; }
      save.disabled = true;
      try { await session.enablePin(a.value); a.value = b.value = ''; d.close(); paint(vt('dev.saved')); } catch (x) { err.textContent = vtError(x); save.disabled = false; }
    });
    d.addEventListener('close', () => { a.value = b.value = ''; d.remove(); paint(); });
    document.body.append(d);
    d.showModal();
    a.focus();
  }
}
