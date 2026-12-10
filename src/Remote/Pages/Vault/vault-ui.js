/* =====================================================================
 * The vault in a session page (Vaultwarden, decision 8 and 11): the button "Tresor" in the toolbar and the popover of 360 px anchored to it. Locked: e-mail (remembered per device), master password, the code of
 * a login in two steps, then PIN and fingerprint. Unlocked: the items that fit this connection first (match.js), search, all entries with chips, the detail of an item, the menu of an item (right click and "...")
 * and the toast after typing. The main action types the password into the session without dead keys (vault-type.js) and copies the current 2FA code, as the Bitwarden app does.
 * Everything a person reads is set with textContent, every text comes from #vt-texts (vault-i18n.js): SEC-05, I18N-01. The session page gives the target (is it connected, how to type into it) and what to do to
 * remember an item for the connection; this module knows nothing of RDP, VNC or SSH.
 * ===================================================================== */
import { VaultSession } from './vault-session.js';
import { vt, vtError } from './vault-i18n.js';
import { icon, el } from './vault-icons.js';
import { copyToDevice } from './clipperm.js';

const MAX_ROWS = 300;
const SLOW_TICK_MS = 20000;

/** Letter, number and a space of the code in the middle: "482913" -> "482 913". */
const spaced = (code) => (code.length === 6 ? code.slice(0, 3) + ' ' + code.slice(3) : code);

/**
 * @param {{root: HTMLElement, button: HTMLElement, config: {origin: string, host: string, port: number, kind: string, user: string, itemId: string, name: string},
 *   target: {connected: () => boolean, type: (text: string) => Promise<boolean>, focus: () => void}, remember: (id: string|null) => Promise<boolean>, session?: VaultSession}} o
 */
export function mountVault({ root, button, config, target, remember, session }) {
  const s = session ?? new VaultSession({ baseUrl: config.origin });
  const server = (() => { try { return new URL(config.origin).host; } catch { return ''; } })();
  const state = { open: false, view: 'locked', item: null, query: '', filter: 'all', mode: 'master', step: 'login', error: '', busy: false, ready: false, remembered: config.itemId || '', shown: new Set() };
  let pop = null, menu = null, toastEl = null, toastTimer = 0, tickTimer = 0, detailTick = null, toastTick = null;
  const badge = el('span', 'vt-badge');
  badge.hidden = true;
  button.classList.add('vt-button');
  button.setAttribute('aria-haspopup', 'dialog');
  button.setAttribute('aria-expanded', 'false');
  button.prepend(icon('key'));
  button.append(badge);

  const target$ = () => ({ host: config.host, port: Number(config.port) || undefined, protocol: config.kind, user: config.user });
  const matches = () => (s.unlocked ? s.matches(target$(), state.remembered) : []);

  // ---------- the button ----------
  function paintButton() {
    const n = matches().length;
    badge.hidden = !s.unlocked || n === 0;
    badge.textContent = String(n);
    button.classList.toggle('open', state.open);
    button.setAttribute('aria-expanded', String(state.open));
  }

  // ---------- open and close ----------
  function open() {
    if (state.open) return;
    state.open = true;
    state.query = ''; state.filter = 'all'; state.error = ''; state.item = null;
    state.view = s.unlocked ? 'list' : 'locked';
    state.mode = !s.unlocked && s.pinAvailable() ? 'pin' : 'master';
    pop = el('div', 'vt-pop'); pop.tabIndex = -1; pop.setAttribute('role', 'dialog'); pop.setAttribute('aria-label', vt('popover'));
    pop.addEventListener('pointerdown', () => { if (s.unlocked) s.touch(); });
    pop.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); if (menu) closeMenu(); else close(true); } });
    root.append(pop);
    place();
    render(true);
    document.addEventListener('pointerdown', outside, true);
    restartTick();
    paintButton();
  }
  function close(focus) {
    if (!state.open) return;
    state.open = false;
    closeMenu(); stopDetailTick();
    pop?.remove(); pop = null;
    document.removeEventListener('pointerdown', outside, true);
    state.shown.clear();
    restartTick();
    paintButton();
    if (focus) target.focus();
  }
  const toggle = () => (state.open ? close(true) : open());
  button.addEventListener('click', toggle);
  const outside = (e) => { if (pop && !pop.contains(e.target) && !button.contains(e.target) && !menu?.contains(e.target) && !toastEl?.contains(e.target)) close(false); };

  /** Under the button, its right edge at the button's right edge; never outside the page. */
  function place() {
    if (!pop) return;
    const r = root.getBoundingClientRect(), b = button.getBoundingClientRect();
    const top = Math.max(0, b.bottom - r.top) + 4;
    pop.style.top = top + 'px';
    pop.style.right = Math.max(8, Math.round(r.right - b.right)) + 'px';
    pop.style.maxHeight = Math.max(240, root.clientHeight - top - 8) + 'px';
  }
  addEventListener('resize', place);
  if (typeof ResizeObserver === 'function') new ResizeObserver(place).observe(root);

  // ---------- one second: the seconds of the lock, the code of the detail ----------
  function restartTick() {
    clearInterval(tickTimer);
    tickTimer = setInterval(tick, state.open || toastEl ? 1000 : SLOW_TICK_MS);
  }
  function tick() {
    if (!s.unlocked) return;
    const ms = s.msUntilLock();
    if (ms === 0) { s.lockNow(); return; }
    if (state.open && pop) { const f = pop.querySelector('.vt-lockin'); if (f) f.textContent = lockText(); }
  }
  function lockText() {
    const ms = s.msUntilLock();
    const { timeoutMinutes } = s.lock.settings();
    if (ms === null) return timeoutMinutes === 'browser' ? vt('lock_browser') : vt('lock_never');
    return ms < 60000 ? vt('lock_soon') : vt('lock_in', { n: Math.ceil(ms / 60000) });
  }

  // ---------- rendering ----------
  function render(focusFirst) {
    if (!pop) return;
    stopDetailTick();
    const keep = pop.querySelector('input:focus')?.name;
    pop.replaceChildren(...(state.view === 'locked' ? lockedView() : state.view === 'detail' ? detailView() : listView(state.view === 'all')));
    paintButton();
    place();
    const want = (keep && pop.querySelector(`input[name="${keep}"]`)) || (focusFirst ? pop.querySelector('input:not([type=checkbox]), button.vt-primary') : null);
    if (want) want.focus(); else if (!pop.contains(document.activeElement)) pop.focus({ preventScroll: true });
  }
  const rerender = () => render(false);

  // --- locked ---
  function lockedView() {
    const form = el('form', 'vt-form'); form.setAttribute('novalidate', '');
    form.append(el('h2', 'vt-title', vt('unlock_title')));
    if (s.email) form.append(el('p', 'vt-sub', vt('account', { email: s.email, server })));
    else form.append(el('p', 'vt-sub', server));
    const fields = [];
    const field = (name, label, type, auto, extra) => {
      const l = el('label', 'vt-field'); l.append(el('span', '', label));
      const i = el('input'); i.name = name; i.type = type; i.autocomplete = auto; i.spellcheck = false; i.autocapitalize = 'none';
      if (extra) Object.assign(i, extra);
      l.append(i); form.append(l); fields.push(i); return i;
    };
    if (!s.email) field('email', vt('email'), 'email', 'off');
    if (state.step === 'code') {
      form.append(el('p', 'vt-hint', state.provider === 1 ? vt('code_mail_hint') : vt('code_hint')));
      field('code', vt('code'), 'text', 'one-time-code', { inputMode: 'numeric' });
    } else if (state.mode === 'pin') {
      field('pin', vt('pin'), 'password', 'off', { inputMode: 'numeric', maxLength: 8 });
    } else {
      field('password', vt('master'), 'password', 'off');
    }
    const err = el('p', 'vt-err', state.error); err.setAttribute('role', 'alert'); form.append(err);
    const go = el('button', 'vt-btn vt-primary', state.busy ? vt('unlocking') : vt('unlock')); go.type = 'submit'; go.disabled = state.busy;
    form.append(go);
    if (state.step === 'login' && s.biometricAvailable() && state.mode === 'pin') {
      const bio = el('button', 'vt-btn', vt('bio')); bio.type = 'button'; bio.disabled = state.busy;
      bio.addEventListener('click', () => run(() => s.unlockWithBiometric()));
      form.append(bio);
    }
    if (state.step === 'login' && state.mode === 'pin') form.append(link(vt('use_master'), () => { state.mode = 'master'; state.error = ''; rerender(); pop.querySelector('input')?.focus(); }));
    else if (state.step === 'login' && s.pinAvailable()) form.append(link(vt('use_pin'), () => { state.mode = 'pin'; state.error = ''; rerender(); pop.querySelector('input')?.focus(); }));
    for (const i of fields) i.disabled = state.busy;
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (state.busy) return;
      const v = (n) => form.elements[n]?.value ?? '';
      if (state.step === 'code') return run(() => s.unlockTwoFactor({ token: v('code') }));
      if (state.mode === 'pin') return run(() => s.unlockWithPin(v('pin')));
      return run(() => s.unlock({ email: s.email || v('email'), password: v('password') }));
    });
    return [form];
  }
  const link = (text, fn) => { const b = el('button', 'vt-link', text); b.type = 'button'; b.addEventListener('click', fn); return b; };

  async function run(action) {
    state.busy = true; state.error = ''; rerender();
    try {
      const r = await action();
      if (r?.status === 'two_factor') { state.step = 'code'; state.provider = r.provider; state.busy = false; rerender(); pop?.querySelector('input')?.focus(); return; }
      state.busy = false; state.step = 'login'; state.view = 'list'; state.error = '';
      rerender();
      pop?.querySelector('.vt-search input')?.focus();
    } catch (e) {
      state.busy = false;
      const code = e?.code;
      state.error = vtError(e);
      if (code === 'vault.pin_reset') state.mode = 'master';
      if (code === 'vault.two_factor_failed') state.step = 'code'; else if (state.step === 'code') state.step = 'login';
      rerender();
      pop?.querySelector('input')?.focus();
    }
  }

  // --- the list: suggestions, all entries ---
  const initial = (item) => (item.name.trim()[0] ?? '?').toUpperCase();
  function userLine(item, hit) {
    const parts = [item.type === 'note' ? vt('note') : (item.login?.username || '')];
    if (hit?.remembered) parts.push(vt('remembered'));
    return parts.filter(Boolean).join(' · ');
  }
  const haystack = (i) => [i.name, i.login?.username, ...(i.login?.uris ?? []).map((u) => u.uri)].filter(Boolean).join('\n').toLowerCase();
  function visibleAll() {
    const q = state.query.trim().toLowerCase();
    const hits = matches();
    const ids = new Set(hits.map((h) => h.item.id));
    let list = s.items.filter((i) => !i.deletedDate);
    if (state.filter === 'match') list = list.filter((i) => ids.has(i.id));
    if (state.filter === 'notes') list = list.filter((i) => i.type === 'note');
    if (q) list = list.filter((i) => haystack(i).includes(q));
    return { list, hits };
  }

  function listView(all) {
    const out = [];
    const search = el('div', 'vt-search'); search.append(icon('search'));
    const input = el('input'); input.name = 'q'; input.type = 'search'; input.value = state.query; input.placeholder = vt('search'); input.setAttribute('aria-label', vt('search')); input.autocomplete = 'off'; input.spellcheck = false;
    input.addEventListener('input', () => { state.query = input.value; refreshRows(); });
    search.append(input);
    out.push(search);
    const hits = matches();
    if (all) out.push(chips(hits.length));
    const rows = el('div', 'vt-rows' + (all ? ' slim' : ''));
    out.push(rows);
    out.push(footer(all));
    refreshRows();
    function refreshRows() {
      rows.replaceChildren();
      const searching = state.query.trim() !== '';
      if (all || searching) {
        const { list } = visibleAll();
        if (!list.length) rows.append(el('p', 'vt-empty', s.items.length ? vt('empty_search') : vt('empty')));
        for (const item of list.slice(0, MAX_ROWS)) rows.append(row(item, hits.find((h) => h.item.id === item.id), all));
        if (list.length > MAX_ROWS) rows.append(el('p', 'vt-empty', vt('too_many')));
      } else {
        rows.append(el('div', 'vt-label', vt('matches', { host: config.host })));
        if (!hits.length) rows.append(el('p', 'vt-empty', vt('matches_none', { host: config.host })));
        for (const h of hits) rows.append(row(h.item, h, false));
      }
    }
    return out;
  }

  function chips(matchCount) {
    const box = el('div', 'vt-chips');
    const all = s.items.filter((i) => !i.deletedDate);
    for (const [key, label] of [['all', vt('f_all', { n: all.length })], ['match', vt('f_match', { n: matchCount })], ['notes', vt('f_notes')]]) {
      const c = el('button', 'vt-chip' + (state.filter === key ? ' on' : ''), label); c.type = 'button'; c.setAttribute('aria-pressed', String(state.filter === key));
      c.addEventListener('click', () => { state.filter = key; rerender(); });
      box.append(c);
    }
    return box;
  }

  function footer(all) {
    const f = el('div', 'vt-foot');
    const left = all ? link(vt('back'), () => { state.view = 'list'; state.query = ''; rerender(); }) : link(vt('all', { n: s.items.filter((i) => !i.deletedDate).length }), () => { state.view = 'all'; state.query = ''; state.filter = 'all'; rerender(); });
    left.classList.add('vt-linkb');
    if (all) left.prepend(icon('left'));
    const lock = el('span', 'vt-lockin', lockText());
    const bt = iconButton('lock', vt('lock_now'), () => { s.lockNow(); });
    f.append(left, lock, bt);
    if (s.lastError && s.lastError.code !== 'vault.session_expired') f.append(el('p', 'vt-hint wide', vt('old_data')));
    return f;
  }

  function iconButton(name, label, fn, cls = '') {
    const b = el('button', 'vt-ib ' + cls); b.type = 'button'; b.title = label; b.setAttribute('aria-label', label); b.append(icon(name));
    b.addEventListener('click', (e) => { e.stopPropagation(); fn(e, b); });
    return b;
  }

  function row(item, hit, slim) {
    const r = el('div', 'vt-row' + (slim ? ' slim' : '') + (hit?.remembered ? ' remembered' : ''));
    const main = el('button', 'vt-row-main'); main.type = 'button';
    const tile = el('span', 'vt-tile' + (hit?.remembered ? ' dark' : ''), initial(item));
    const text = el('span', 'vt-row-text');
    text.append(el('span', 'vt-name', item.name), el('span', 'vt-user', userLine(item, hit)));
    main.append(tile, text);
    main.addEventListener('click', () => (slim || item.type === 'note' ? showDetail(item) : typePassword(item)));
    r.append(main);
    if (item.type === 'login') {
      r.append(iconButton('keyboard', vt('type_password'), () => typePassword(item)), iconButton('copy', vt('copy_password'), () => copyField(item.login.password, 'no_password')));
    }
    r.append(iconButton('more', vt('more'), (e, b) => { const rect = b.getBoundingClientRect(); openMenu(item, rect.left, rect.bottom); }));
    r.addEventListener('contextmenu', (e) => { e.preventDefault(); openMenu(item, e.clientX, e.clientY); });
    return r;
  }

  // ---------- the menu of an item ----------
  function openMenu(item, x, y) {
    closeMenu();
    const m = el('div', 'menu vt-menu'); m.setAttribute('role', 'menu');
    const add = (iconName, label, fn, { disabled = false, title = '' } = {}) => {
      const b = el('button', 'menu-item'); b.type = 'button'; b.setAttribute('role', 'menuitem');
      b.append(icon(iconName), el('span', '', label));
      if (disabled) { b.setAttribute('aria-disabled', 'true'); b.title = title; b.classList.add('off'); }
      else b.addEventListener('click', () => { closeMenu(); fn(); });
      m.append(b);
    };
    const login = item.type === 'login' ? item.login : null;
    if (login) {
      add('keyboard', vt('type_password'), () => typePassword(item));
      add('keyboard', vt('type_user'), () => typeUser(item));
      add('user', vt('copy_user'), () => copyField(login.username, 'no_user'));
      add('copy', vt('copy_password'), () => copyField(login.password, 'no_password'));
      if (login.totp) add('copy', vt('copy_totp'), () => copyTotp(item));
    }
    add('eye', vt('view'), () => showDetail(item));
    add('edit', vt('edit'), () => {}, { disabled: true, title: vt('edit_soon') });
    root.append(m);
    const w = m.offsetWidth, h = m.offsetHeight;
    m.style.left = Math.max(8, Math.min(x, innerWidth - w - 8)) + 'px';
    m.style.top = Math.max(8, Math.min(y, innerHeight - h - 8)) + 'px';
    menu = m;
    m.querySelector('.menu-item:not(.off)')?.focus();
    m.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); closeMenu(); } });
  }
  function closeMenu() { menu?.remove(); menu = null; }

  // ---------- the detail ----------
  // the first code is made before the view is drawn, so the field never shows a stand-in that is swapped (SHELL-02)
  async function showDetail(item) {
    const t = item.login?.totp ? await s.totp(item).catch(() => null) : null;
    const first = t ? { code: t.code, until: Date.now() + t.secondsLeft * 1000 } : null;
    state.item = item; state.first = first; state.from = state.view === 'all' ? 'all' : 'list'; state.view = 'detail'; state.shown.clear(); rerender();
  }

  function detailView() {
    const item = state.item;
    const out = [];
    const head = el('div', 'vt-head');
    head.append(iconButton('left', vt('back'), () => { state.view = state.from === 'all' ? 'all' : 'list'; rerender(); }), el('span', 'vt-tile dark', initial(item)), el('span', 'vt-headname', item.name));
    const edit = iconButton('edit', vt('edit') + ' (' + vt('edit_soon') + ')', () => {}); edit.setAttribute('aria-disabled', 'true'); edit.classList.add('off'); edit.title = vt('edit_soon');
    head.append(edit);
    out.push(head);
    const box = el('div', 'vt-fields');
    const login = item.login;
    const field = (label, value, { mono = true, secret = false, buttons = [], id = '' } = {}) => {
      const f = el('div', 'vt-field-row');
      const body = el('div', 'vt-field-body');
      body.append(el('div', 'vt-field-label', label));
      const shown = !secret || state.shown.has(id);
      const val = el('div', 'vt-field-value' + (mono ? ' mono' : ''), shown ? value : '••••••••••••');
      body.append(val);
      f.append(body);
      if (secret) f.append(iconButton(shown ? 'eye-off' : 'eye', shown ? vt('hide') : vt('show'), () => { if (shown) state.shown.delete(id); else state.shown.add(id); rerender(); }));
      for (const b of buttons) f.append(b);
      box.append(f);
      return val;
    };
    if (login) {
      if (login.username) field(vt('f_user'), login.username, { buttons: [iconButton('keyboard', vt('type_user'), () => typeUser(item)), iconButton('copy', vt('copy'), () => copyField(login.username, 'no_user'))] });
      if (login.password) field(vt('f_password'), login.password, { secret: true, id: 'pw', buttons: [iconButton('keyboard', vt('type'), () => typePassword(item)), iconButton('copy', vt('copy'), () => copyField(login.password, 'no_password'))] });
      if (login.totp) {
        const val = field(vt('f_totp'), freshCode(state.first), { buttons: [iconButton('copy', vt('copy'), () => copyTotp(item))] });
        startDetailTick(item, val, state.first);
      }
      for (const u of login.uris) field(vt('f_address'), u.uri);
    }
    item.fields.forEach((f, idx) => {
      if (f.type === 3) return;
      const hidden = f.type === 1;
      field(f.name || '', f.type === 2 ? String(f.value === 'true') : f.value ?? '', { secret: hidden, id: 'cf' + idx, buttons: [iconButton('copy', vt('copy'), () => copyField(f.value, 'no_password'))] });
    });
    if (box.children.length) out.push(box);
    if (item.notes) { const n = el('div', 'vt-notes'); n.append(el('div', 'vt-field-label', vt('f_notes_label')), el('div', 'vt-notes-text', item.notes)); out.push(n); }
    if (item.type === 'login') {
      const l = el('label', 'switch reverse vt-remember');
      const i = el('input'); i.type = 'checkbox'; i.setAttribute('role', 'switch'); i.checked = state.remembered === item.id;
      i.addEventListener('change', async () => {
        const want = i.checked ? item.id : null;
        i.disabled = true;
        const ok = await remember(want);
        i.disabled = false;
        if (ok) { state.remembered = want ?? ''; paintButton(); } else i.checked = !i.checked;
      });
      const tx = el('span', 'switch-text'); tx.append(el('span', '', vt('remember', { name: config.name })));
      l.append(i, el('span', 'sw'), tx);
      out.push(l);
    }
    return out;
  }

  const freshCode = (c) => (c && c.until > Date.now() ? spaced(c.code) + ' · ' + vt('seconds', { s: Math.ceil((c.until - Date.now()) / 1000) }) : '');
  function startDetailTick(item, valueEl, first) {
    const live = first && first.until > Date.now() ? first : null;
    let code = live?.code ?? '', until = live?.until ?? 0;
    const paint = async () => {
      if (!valueEl.isConnected) return;
      const now = Date.now();
      if (now >= until) {
        try { const t = await s.totp(item); code = t.code; until = now + t.secondsLeft * 1000; } catch (e) { valueEl.textContent = vtError(e); stopDetailTick(); return; }
      }
      valueEl.textContent = spaced(code) + ' · ' + vt('seconds', { s: Math.max(0, Math.ceil((until - now) / 1000)) });
    };
    if (!live) paint();
    detailTick = setInterval(paint, 1000);
  }
  function stopDetailTick() { clearInterval(detailTick); detailTick = null; }

  // ---------- doing something with an item ----------
  async function guard() { if (s.touch()) return true; state.view = 'locked'; if (state.open) rerender(); return false; }

  async function copyText(text) {
    const r = await copyToDevice(text);
    return !!r?.ok;
  }
  async function copyField(value, missing) {
    if (!(await guard())) return;
    if (!value) return flash(vt(missing));
    if (await copyText(value)) flash(vt('copied')); else flash(vt('copy_failed'), 'danger');
  }
  async function copyTotp(item) {
    if (!(await guard())) return;
    let t;
    try { t = await s.totp(item); } catch (e) { return flash(vtError(e), 'danger'); }
    if (!t) return flash(vt('no_totp'));
    if (await copyText(t.code)) showCodeToast(item, vt('copied_totp'), t); else showCodeToast(item, vt('copy_failed'), t, 'danger');
  }

  /** Types into the session; false when it is not connected. The text is never kept here. */
  async function typeInto(text) {
    if (!target.connected()) { flash(vt('not_connected'), 'danger'); return false; }
    const ok = await target.type(text);
    if (!ok) flash(vt('not_connected'), 'danger');
    return ok;
  }
  async function typeUser(item) {
    if (!(await guard())) return;
    const u = item.login?.username;
    if (!u) return flash(vt('no_user'));
    if (await typeInto(u)) { close(true); flash(vt('done_user')); }
  }
  /** The main action: the password into the session, then the current 2FA code to the clipboard with a toast (as the Bitwarden app). */
  async function typePassword(item) {
    if (!(await guard())) return;
    const pw = item.login?.password;
    if (!pw) return flash(vt('no_password'));
    if (!(await typeInto(pw))) return;
    close(true);
    let t = null;
    try { t = await s.totp(item); } catch (e) { flash(vt('done_typed') + '. ' + vtError(e), 'danger'); return; }
    if (!t) return flash(vt('done_typed'));
    if (await copyText(t.code)) showCodeToast(item, vt('done_typed_totp'), t); else showCodeToast(item, vt('done_typed') + '. ' + vt('copy_failed'), t, 'danger');
  }

  // ---------- the toast ----------
  function toastBox() {
    toastEl?.remove(); clearTimeout(toastTimer); clearInterval(toastTick); toastTick = null;
    const box = el('div', 'vt-toasts');
    const t = el('div', 'toast vt-toast'); t.setAttribute('role', 'status');
    box.append(t); root.append(box);
    toastEl = box;
    restartTick();
    return t;
  }
  function endToast() { toastEl?.remove(); toastEl = null; clearTimeout(toastTimer); clearInterval(toastTick); toastTick = null; restartTick(); }

  function flash(text, kind) {
    const t = toastBox();
    if (kind) t.classList.add(kind);
    const body = el('div', 'toast-text'); body.append(el('div', 'vt-toast-line', text));
    t.append(body);
    toastTimer = setTimeout(endToast, 4000);
  }

  /** "Passwort eingetippt. 2FA-Code kopiert", the code, the seconds it is valid, an icon to copy it again. Gone when the code is. */
  function showCodeToast(item, text, first, kind) {
    const t = toastBox();
    if (kind) t.classList.add(kind);
    const body = el('div', 'toast-text');
    const line = el('div', 'vt-toast-line', text);
    const left = el('div', 'vt-toast-sub');
    body.append(line, left);
    const codeEl = el('div', 'vt-toast-code');
    const again = iconButton('copy', vt('copy_again'), async () => { const ok = await copyText(codeEl.dataset.code); if (ok) { line.textContent = vt('copied_totp'); } });
    t.append(body, codeEl, again);
    let until = Date.now() + first.secondsLeft * 1000;
    const paint = () => {
      const left_ = Math.ceil((until - Date.now()) / 1000);
      if (left_ <= 0) { endToast(); return; }
      left.textContent = vt('valid_for', { s: left_ });
    };
    codeEl.textContent = spaced(first.code); codeEl.dataset.code = first.code;
    paint();
    toastTick = setInterval(paint, 1000);
  }

  // ---------- the session of the vault ----------
  s.on((kind) => {
    if (kind === 'locked') { state.view = 'locked'; state.item = null; state.step = 'login'; state.mode = s.pinAvailable() ? 'pin' : 'master'; state.error = ''; closeMenu(); if (state.open) rerender(); }
    if (kind === 'unlocked' && state.open && state.view === 'locked') { state.view = 'list'; rerender(); }
    if (kind === 'items' && state.open && state.view !== 'locked' && state.view !== 'detail') rerender();
    paintButton();
  });
  s.init().then((ok) => {
    state.ready = true;
    if (!ok && s.lastError) state.error = vtError(s.lastError);
    if (state.open && ok && state.view === 'locked') state.view = 'list';
    if (state.open) rerender();
    paintButton();
  }).catch(() => { state.ready = true; });
  restartTick();
  addEventListener('pagehide', () => { try { s.cancelPending(); } catch { /* egal */ } });

  return { open, close, session: s, state };
}
