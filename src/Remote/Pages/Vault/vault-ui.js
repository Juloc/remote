/* =====================================================================
 * The vault in a session page (Vaultwarden, decision 8 and 11), shown in the side panel the page gives (side-panel.js, decision 38; the button "Tresor" is the page's). Locked: e-mail (remembered per device), master password, the code of
 * a login in two steps, then PIN and fingerprint. Unlocked: the items that fit this connection first (match.js), search, all entries with chips, the detail of an item, the menu of an item (right click and "...")
 * and the toast after typing. The main action types the password into the session without dead keys (vault-type.js) and copies the current 2FA code, as the Bitwarden app does.
 * Everything a person reads is set with textContent, every text comes from #vt-texts (vault-i18n.js): SEC-05, I18N-01. The session page gives the target (is it connected, how to type into it) and what to do to
 * remember an item for the connection; this module knows nothing of RDP, VNC or SSH.
 * On a phone (a narrow screen or a finger, vault-phone-logic.js) the panel is a sheet from below with touch sizes and a PIN pad, and the row of pills of vault-phone.js comes up when a password is asked for.
 * Editing (step 5, decision 13): the pencil of the detail and "Bearbeiten" of the menu open the form in the same panel; what is saved and how is vault-edit.js and VaultSession.saveEdit.
 * ===================================================================== */
import { VaultSession } from './vault-session.js';
import { vt, vtError } from './vault-i18n.js';
import { icon, el } from './vault-icons.js';
import { copyToDevice } from './clipperm.js';
import { mountStrip } from './vault-phone.js';
import { MEDIA_QUERY, isPhone, pinAfter } from './vault-phone-logic.js';
import { typedText } from './vault-type.js';
import { createClipboardGuard } from './vault-clip.js';
import { MASTER_FIELD, noSave } from './vault-fields.js';
import { validateEdit, isDirty, FIELD_TEXT, FIELD_HIDDEN } from './vault-edit.js';

const MAX_ROWS = 300;
const SLOW_TICK_MS = 20000;

/** Letter, number and a space of the code in the middle: "482913" -> "482 913". */
const spaced = (code) => (code.length === 6 ? code.slice(0, 3) + ' ' + code.slice(3) : code);

/**
 * @param {{root: HTMLElement, host: {body: HTMLElement, open: () => boolean, close: () => boolean, isOpen: () => boolean, hasFocus: () => boolean, hooks: (h: object) => void, setBadge: (n: number) => void}, config: {origin: string, host: string, port: number, kind: string, user: string, itemId: string, name: string},
 *   target: {connected: () => boolean, type: (text: string) => Promise<boolean>, focus: () => void}, remember: (id: string|null) => Promise<boolean>, session?: VaultSession,
 *   stage?: HTMLElement, stripMode?: 'always'|'prompt'}} o
 *   stage: the picture or the terminal (the row of pills sits on its lower edge); stripMode: the row is there from the start ('always', a picture) or only when asked for ('prompt', a terminal).
 */
export function mountVault({ root, host, config, target, remember, session, stage, stripMode = 'always' }) {
  const s = session ?? new VaultSession({ baseUrl: config.origin, person: root.dataset.vaultPerson || '' })   // the page names the signed-in person: the vault is bound to them;
  const server = (() => { try { return new URL(config.origin).host; } catch { return ''; } })();
  const state = { open: false, view: 'locked', item: null, edit: null, query: '', filter: 'all', mode: 'master', step: 'login', error: '', busy: false, ready: false, fromStrip: false, remembered: config.itemId || '', shown: new Set() };
  let pop = null, menu = null, menuCatcher = null, pinBuf = '', strip = null, toastEl = null, toastTimer = 0, tickTimer = 0, detailTick = null, toastTick = null;
  const target$ = () => ({ host: config.host, port: Number(config.port) || undefined, protocol: config.kind, user: config.user });
  const matches = () => (s.unlocked ? s.matches(target$(), state.remembered) : []);

  // ---------- the button of the page ----------
  /** How many entries fit this connection stands on the button "Tresor"; the row of pills follows. */
  function paintButton() {
    host.setBadge(s.unlocked ? matches().length : 0);
    strip?.refresh();
  }

  // ---------- phone or computer ----------
  const mq = typeof matchMedia === 'function' ? matchMedia(MEDIA_QUERY) : null;
  const phone = () => isPhone(mq);
  /** The row of pills exists while the screen is a phone's; a turned or resized window may change that. */
  function syncStrip() {
    if (phone() && !strip && stage) {
      strip = mountStrip({
        root, stage, session: s, host: config.host, mode: stripMode,
        hits: () => (s.unlocked ? matches() : []),
        actions: { tap: (item) => (item.type === 'note' ? showDetail(item) : typePassword(item)), menu: (item, rect) => openMenu(item, rect.left, rect.bottom, rect), unlock: () => open('locked', { fromStrip: true }), search: () => open('all') },
      });
      paintButton();
    } else if (!phone() && strip) {
      strip.suspend(true); strip.element.remove(); strip = null;
      paintButton();
    }
  }
  /** The layout changed: what is open stays, with the entry being edited, in the sizes of the other layout. */
  mq?.addEventListener?.('change', () => {
    syncStrip();
    if (!pop) return;
    pop.className = popClass();
    strip?.suspend(true);
    render(false);
  });
  const popClass = () => 'vt-pop' + (phone() ? ' vt-sheet' : '');

  // ---------- open and close ----------
  /** `view`: where to begin ('locked', 'all' or 'detail'); none: the suggestions, or the unlock form. `focus`: the keyboard goes to the vault (not when the panel came back by itself). */
  function open(view, { focus = true, fromStrip = false } = {}) {
    if (state.open) return;
    state.open = true;
    if (!host.open()) { state.open = false; return; }
    state.fromStrip = fromStrip;
    state.query = ''; state.filter = 'all'; state.error = ''; pinBuf = '';
    if (view !== 'detail' && view !== 'edit') state.item = null;
    if (view !== 'edit') state.edit = null;
    state.view = view ?? (s.unlocked ? 'list' : 'locked');
    if (!s.unlocked) state.view = 'locked';
    state.mode = !s.unlocked && s.pinAvailable() ? 'pin' : 'master';
    pop = el('div', popClass()); pop.tabIndex = -1;
    pop.addEventListener('pointerdown', () => { if (s.unlocked) s.touch(); });
    pop.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      e.preventDefault(); e.stopPropagation();
      if (menu) closeMenu();
      else if (state.view === 'edit') { if (!editDirty()) cancelEdit(); }          // a form with changes is left by "Abbrechen" only
      else close(true);
    });
    strip?.suspend(true);
    host.body.replaceChildren(pop);
    render(focus);
    restartTick();
    paintButton();
  }
  /** `force`: also a form with changes. Otherwise closing the panel or showing another one does not throw the changes away. */
  function close(focus, force) {
    if (!state.open) return;
    if (!force && state.view === 'edit' && editDirty()) return;
    state.open = false;
    state.edit = null;
    closeMenu(); stopDetailTick();
    pop?.remove(); pop = null; pinBuf = '';
    strip?.suspend(false);
    state.shown.clear();
    restartTick();
    paintButton();
    host.close();
    if (focus) target.focus();
  }
  /** Something went into the session: a sheet of the phone goes away, the panel beside the picture stays and the keyboard goes to the machine. */
  const typedDone = () => { if (phone()) close(true); else target.focus(); };

  // ---------- one second: the seconds of the lock, the code of the detail ----------
  function restartTick() {
    clearInterval(tickTimer);
    tickTimer = setInterval(tick, state.open || toastEl ? 1000 : SLOW_TICK_MS);
  }
  function tick() {
    s.expirePending();                                // a half-done two-step login does not outlive its 5 minutes, locked or not
    if (!s.unlocked) return;
    if (s.checkLock()) return;                        // locked in another tab, or the entry is gone: a missing entry never means "never"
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
    pop.onkeydown = null;
    const had = pop.contains(document.activeElement);        // a list drawn again by itself never takes the keyboard from the machine
    const keep = pop.querySelector('input:focus, textarea:focus')?.name;
    const scrolled = pop.querySelector('.vt-edit')?.scrollTop ?? 0;
    const views = state.view === 'locked' ? (phone() && state.step === 'login' && state.mode === 'pin' ? pinView() : lockedView()) : state.view === 'detail' ? detailView() : state.view === 'edit' ? editView() : listView(state.view === 'all');
    pop.replaceChildren(...views);
    paintButton();
    const body = pop.querySelector('.vt-edit');
    if (body && scrolled) body.scrollTop = scrolled;
    const want = (keep && pop.querySelector(`[name="${keep}"]`)) || (focusFirst ? pop.querySelector('input:not([type=checkbox]), button.vt-primary') : null);
    if (want && (focusFirst || had)) want.focus({ preventScroll: true }); else if ((focusFirst || had) && !pop.contains(document.activeElement)) pop.focus({ preventScroll: true });
  }
  const rerender = () => render(false);

  /** What follows a successful unlock: asked for by the row of pills, the sheet goes away (the pills are there); else the entries show. */
  function unlockedNow() {
    state.step = 'login'; state.error = ''; pinBuf = '';
    if (phone() && state.fromStrip) { close(false); paintButton(); return; }
    const held = host.hasFocus();
    state.view = 'list'; rerender();
    if (held && !phone()) pop?.querySelector('.vt-search input')?.focus();
  }

  // --- locked, on the phone with a PIN: the pad ---
  function pinView() {
    const box = el('div', 'vt-pin');
    box.append(el('h2', 'vt-title', vt('unlock_title')), el('p', 'vt-sub', s.email ? vt('account', { email: s.email, server }) : server));
    const dots = el('div', 'vt-dots'); dots.setAttribute('role', 'img'); dots.setAttribute('aria-label', vt('pin'));
    for (let i = 0; i < Math.max(4, pinBuf.length); i++) dots.append(el('span', 'vt-dot' + (i < pinBuf.length ? ' on' : '')));
    const err = el('p', 'vt-err', state.error); err.setAttribute('role', 'alert');
    const pad = el('div', 'vt-pad');
    const key = (label, cls, fn, aria) => {
      const b = el('button', 'vt-key ' + cls, label); b.type = 'button'; b.disabled = state.busy;
      if (aria) b.setAttribute('aria-label', aria);
      b.addEventListener('pointerdown', (e) => e.preventDefault());
      b.addEventListener('click', fn); pad.append(b); return b;
    };
    const press = (k) => { pinBuf = pinAfter(pinBuf, k); state.error = ''; rerender(); };
    for (const d of '123456789') key(d, '', () => press(d));
    if (s.biometricAvailable()) key(vt('p_finger'), 'vt-key-alt', () => run(() => s.unlockWithBiometric()));
    else pad.append(el('span'));
    key('0', '', () => press('0'));
    const back = key('', '', () => press('back'), vt('p_delete')); back.append(icon('backspace'));
    const go = el('button', 'vt-btn vt-primary', state.busy ? vt('unlocking') : vt('unlock')); go.type = 'button'; go.disabled = state.busy || pinBuf.length < 4;      // 4: PINs set before 6 digits were required still work
    go.addEventListener('click', () => submitPin());
    box.append(dots, err, pad, go, link(vt('use_master'), () => { state.mode = 'master'; state.error = ''; pinBuf = ''; rerender(); pop.querySelector('input')?.focus(); }));
    pop.onkeydown = (e) => {                                                   // a keyboard with the sheet: digits, backspace, enter
      if (/^\d$/.test(e.key)) { press(e.key); e.preventDefault(); } else if (e.key === 'Backspace') { press('back'); e.preventDefault(); } else if (e.key === 'Enter') { if (!state.busy && pinBuf.length >= 4) submitPin(); e.preventDefault(); }
    };
    return [box];
  }
  function submitPin() { if (state.busy) return null; const pin = pinBuf; pinBuf = ''; return run(() => s.unlockWithPin(pin)); }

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
      if (type === 'password') noSave(i);                                  // the master password and the PIN are not for the browser's password store
      l.append(i); form.append(l); fields.push(i); return i;
    };
    if (!s.email) field('email', vt('email'), 'email', 'off');
    if (state.step === 'code') {
      form.append(el('p', 'vt-hint', state.provider === 1 ? vt('code_mail_hint') : vt('code_hint')));
      field('code', vt('code'), 'text', 'one-time-code', { inputMode: 'numeric' });
    } else if (state.mode === 'pin') {
      field('pin', vt('pin'), 'password', 'off', { inputMode: 'numeric', maxLength: 8 });
    } else {
      field(MASTER_FIELD.name, vt('master'), 'password', 'off', { id: MASTER_FIELD.id });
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
      return run(() => s.unlock({ email: s.email || v('email'), password: v(MASTER_FIELD.name) }));
    });
    return [form];
  }
  const link = (text, fn) => { const b = el('button', 'vt-link', text); b.type = 'button'; b.addEventListener('click', fn); return b; };

  async function run(action) {
    state.busy = true; state.error = ''; rerender();
    try {
      const r = await action();
      if (r?.status === 'two_factor') { state.step = 'code'; state.provider = r.provider; state.busy = false; rerender(); pop?.querySelector('input')?.focus(); return; }
      state.busy = false;
      unlockedNow();
    } catch (e) {
      state.busy = false;
      const code = e?.code;
      state.error = vtError(e);
      pinBuf = '';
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
    main.addEventListener('click', () => ((slim && !phone()) || item.type === 'note' ? showDetail(item) : typePassword(item)));   // on a phone a tap is what a pill does
    r.append(main);
    if (item.type === 'login' && !phone()) {
      r.append(iconButton('keyboard', vt('type_password'), () => typePassword(item)), iconButton('copy', vt('copy_password'), () => copyField(item.login.password, 'no_password')));
    }
    r.append(iconButton('more', vt('more'), (e, b) => { const rect = b.getBoundingClientRect(); openMenu(item, rect.left, rect.bottom, rect); }));
    r.addEventListener('contextmenu', (e) => { e.preventDefault(); const rect = r.getBoundingClientRect(); openMenu(item, e.clientX, e.clientY, phone() ? rect : undefined); });
    return r;
  }

  // ---------- the menu of an item ----------
  /** `anchor`: the rectangle of what was pressed; on a phone the menu stands above it (below when there is no room), 44 px rows, a tap outside closes it. */
  function openMenu(item, x, y, anchor) {
    closeMenu();
    const ph = phone();
    const m = el('div', 'menu vt-menu' + (ph ? ' vt-menu-phone' : '')); m.setAttribute('role', 'menu');
    const add = (iconName, label, fn, { disabled = false, title = '', soon = '' } = {}) => {
      const b = el('button', 'menu-item'); b.type = 'button'; b.setAttribute('role', 'menuitem');
      b.append(icon(iconName), el('span', '', label));
      if (soon) b.append(el('span', 'vt-soon', soon));
      if (disabled) { b.setAttribute('aria-disabled', 'true'); b.title = title; b.classList.add('off'); }
      else b.addEventListener('click', () => { closeMenu(); fn(); });
      m.append(b);
    };
    const login = item.type === 'login' ? item.login : null;
    if (ph) m.append(el('div', 'vt-menu-head', [item.name, login?.username].filter(Boolean).join(' · ')));
    if (login) {
      if (!ph) add('keyboard', vt('type_password'), () => typePassword(item));
      add('keyboard', vt('type_user'), () => typeUser(item));
      add('user', vt('copy_user'), () => copyField(login.username, 'no_user'));
      add('copy', vt('copy_password'), () => copyField(login.password, 'no_password'));
      if (login.totp) add('copy', vt('copy_totp'), () => copyTotp(item));
    }
    add('eye', vt('view'), () => showDetail(item));
    if (s.canEdit(item)) add('edit', vt('edit'), () => startEdit(item));
    else add('edit', vt('edit'), () => {}, { disabled: true, title: vt('edit_na'), soon: ph ? vt('edit_ro') : '' });
    if (ph) {
      menuCatcher = el('div', 'vt-catch vt-catch-menu');
      menuCatcher.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); closeMenu(); });
      root.append(menuCatcher);
    }
    root.append(m);
    const w = m.offsetWidth, h = m.offsetHeight;
    if (ph && anchor) {
      m.style.left = Math.max(8, Math.min(anchor.left, innerWidth - w - 8)) + 'px';
      m.style.top = Math.max(8, anchor.top - h - 8 >= 8 ? anchor.top - h - 8 : Math.min(anchor.bottom + 8, innerHeight - h - 8)) + 'px';
    } else {
      m.style.left = Math.max(8, Math.min(x, innerWidth - w - 8)) + 'px';
      m.style.top = Math.max(8, Math.min(y, innerHeight - h - 8)) + 'px';
    }
    menu = m;
    if (!ph) m.querySelector('.menu-item:not(.off)')?.focus();
    m.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); closeMenu(); } });
  }
  function closeMenu() { menu?.remove(); menu = null; menuCatcher?.remove(); menuCatcher = null; }

  // ---------- the detail ----------
  // the first code is made before the view is drawn, so the field never shows a stand-in that is swapped (SHELL-02)
  async function showDetail(item, from) {
    const t = item.login?.totp ? await s.totp(item).catch(() => null) : null;
    const first = t ? { code: t.code, until: Date.now() + t.secondsLeft * 1000 } : null;
    const was = state.open;
    state.item = item; state.first = first; state.from = from ?? (!was ? 'strip' : state.view === 'all' ? 'all' : 'list'); state.shown.clear(); state.edit = null;
    if (!was) { open('detail'); return; }
    state.view = 'detail'; rerender();
  }

  function detailView() {
    const item = state.item;
    const out = [];
    const head = el('div', 'vt-head');
    if (!(phone() && state.from === 'strip')) head.append(iconButton('left', vt('back'), () => { if (state.from === 'strip') return close(false); state.view = state.from === 'all' ? 'all' : 'list'; rerender(); }));
    head.append(el('span', 'vt-tile dark', initial(item)), el('span', 'vt-headname', item.name));
    if (s.canEdit(item)) head.append(iconButton('edit', vt('edit'), () => startEdit(item)));
    else { const edit = iconButton('edit', vt('edit_na'), () => {}); edit.setAttribute('aria-disabled', 'true'); edit.classList.add('off'); head.append(edit); }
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

  // ---------- editing (step 5, decision 13) ----------
  const editDirty = () => !!state.edit && isDirty(state.edit.handle.model, state.edit.model);

  /** Opens the form for an item (from the pencil of the detail, or "Bearbeiten" of a menu). */
  async function startEdit(item) {
    if (!(await guard())) return;
    let handle;
    try { handle = await s.beginEdit(item.id); } catch (e) { return flash(vtError(e), 'danger'); }
    const was = state.open;
    const from = was && state.view === 'detail' ? state.from : !was ? 'strip' : state.view === 'all' ? 'all' : 'list';
    state.item = item; state.from = from; state.first = null;
    state.edit = { handle, model: structuredClone(handle.model), errors: {}, error: '', conflict: false, busy: false, shown: new Set() };
    if (!was) { open('edit'); return; }
    state.view = 'edit'; rerender();
  }

  /** Back to the detail of the item, as it is now (after a save, a cancel, a reload). */
  async function backToDetail(item) {
    const from = state.from;
    state.edit = null;
    await showDetail(item, from);
  }
  function cancelEdit() { const item = state.item; return backToDetail(s.items.find((i) => i.id === item.id) ?? item); }

  async function saveEdit() {
    const ed = state.edit;
    if (!ed || ed.busy) return;
    if (!(await guard())) return;
    const v = validateEdit(ed.model);
    ed.errors = v.errors; ed.error = ''; ed.conflict = false;
    if (!v.ok) { rerender(); pop?.querySelector('[aria-invalid="true"]')?.focus(); return; }
    ed.busy = true; rerender();
    try {
      const saved = await s.saveEdit(ed.handle, ed.model);
      if (state.edit !== ed) return;                                              // locked or left meanwhile
      await backToDetail(saved ?? s.items.find((i) => i.id === ed.handle.id));
      flash(vt('saved'));
    } catch (e) {
      if (state.edit !== ed) return;
      ed.busy = false; ed.error = vtError(e); ed.conflict = e?.code === 'vault.edit_conflict';
      rerender();
    }
  }

  /** "Neu laden" after a conflict: take the server's state and show the entry as it is now; the changes of the form are dropped. */
  async function reloadAfterConflict() {
    const ed = state.edit;
    if (!ed || ed.busy) return;
    ed.busy = true; rerender();
    try {
      await s.sync();
      const now = s.items.find((i) => i.id === ed.handle.id);
      if (now) await backToDetail(now); else { state.edit = null; state.view = state.from === 'all' ? 'all' : 'list'; rerender(); }
    } catch (e) { if (state.edit === ed) { ed.busy = false; ed.error = vtError(e); ed.conflict = false; rerender(); } }
  }

  function editView() {
    const ed = state.edit;
    const m = ed.model;
    const isLogin = state.item.type === 'login';
    const out = [];
    const head = el('div', 'vt-head');
    head.append(el('span', 'vt-tile dark', initial(state.item)), el('span', 'vt-headname', vt('e_title')));
    out.push(head);

    const form = el('form', 'vt-edit-form'); form.setAttribute('novalidate', '');
    const body = el('div', 'vt-edit');
    const errs = new Map();                                                       // the error line of a field, by key: it goes when the field is right again
    let lastTouch = 0;
    const typed = () => { const now = Date.now(); if (now - lastTouch > 5000) { lastTouch = now; s.touch(); } };
    const errLine = (key) => {
      const code = key.startsWith('uri:') ? ed.errors.uris?.[Number(key.slice(4))] : ed.errors[key];
      const p = el('p', 'vt-ferr', code ? vt('e_' + code) : '');
      errs.set(key, p);
      return p;
    };
    const recheck = () => {
      if (!Object.keys(ed.errors).length) return;
      const v = validateEdit(m);
      ed.errors = v.errors;
      for (const [key, p] of errs) {
        const code = key.startsWith('uri:') ? v.errors.uris?.[Number(key.slice(4))] : v.errors[key];
        p.textContent = code ? vt('e_' + code) : '';
        const input = p.previousElementSibling?.querySelector?.('input') ?? p.previousElementSibling;
        if (input?.setAttribute) input.setAttribute('aria-invalid', String(!!code));
      }
    };
    /** A text input; `secret`: masked, with an eye in the same row. */
    const input = ({ id, label, get, set, secret = false, mono = false, wide = false, errKey = '', remove = null, textarea = false }) => {
      const row = el('div', 'vt-ef-row');
      const i = el(textarea ? 'textarea' : 'input');
      i.id = 'vt-e-' + id; i.name = id; i.value = get() ?? '';
      if (!textarea) { i.type = secret && !ed.shown.has(id) ? 'password' : 'text'; i.autocomplete = 'off'; i.autocapitalize = 'none'; if (secret) noSave(i); } else i.rows = 4;
      i.spellcheck = false; i.disabled = ed.busy;
      if (mono) i.classList.add('mono');
      if (label) i.setAttribute('aria-label', label);
      if (errKey && (errKey.startsWith('uri:') ? ed.errors.uris?.[Number(errKey.slice(4))] : ed.errors[errKey])) i.setAttribute('aria-invalid', 'true');
      i.addEventListener('input', () => { set(i.value); typed(); recheck(); });
      row.append(i);
      if (secret) {
        const eye = iconButton(ed.shown.has(id) ? 'eye-off' : 'eye', ed.shown.has(id) ? vt('hide') : vt('show'), () => {
          const on = !ed.shown.has(id);
          if (on) ed.shown.add(id); else ed.shown.delete(id);
          i.type = on ? 'text' : 'password';
          eye.replaceChildren(icon(on ? 'eye-off' : 'eye')); const word = on ? vt('hide') : vt('show'); eye.title = word; eye.setAttribute("aria-label", word);
        });
        eye.disabled = ed.busy;
        row.append(eye);
      }
      if (remove) { const b = iconButton('x', remove.label, remove.fn); b.disabled = ed.busy; row.append(b); }
      return row;
    };
    const group = (label, id) => { const g = el('div', 'vt-ef'); if (label) { const l = el('label', 'vt-field-label', label); if (id) l.htmlFor = 'vt-e-' + id; g.append(l); } return g; };
    const addLink = (label, fn) => { const b = link(label, fn); b.classList.add('vt-linkb', 'vt-add'); b.disabled = ed.busy; b.prepend(icon('plus')); return b; };

    let g = group(vt('e_name'), 'name');
    g.append(input({ id: 'name', label: vt('e_name'), get: () => m.name, set: (v) => { m.name = v; }, errKey: 'name' }), errLine('name'));
    body.append(g);
    if (isLogin) {
      g = group(vt('f_user'), 'username');
      g.append(input({ id: 'username', label: vt('f_user'), get: () => m.username, set: (v) => { m.username = v; }, mono: true }));
      body.append(g);
      g = group(vt('f_password'), 'password');
      g.append(input({ id: 'password', label: vt('f_password'), get: () => m.password, set: (v) => { m.password = v; }, secret: true, mono: true }));
      body.append(g);
      g = group(vt('e_totp'), 'totp');
      g.append(input({ id: 'totp', label: vt('e_totp'), get: () => m.totp, set: (v) => { m.totp = v; }, secret: true, mono: true }));
      body.append(g);
      g = group(vt('e_uris'));
      m.uris.forEach((u, idx) => {
        g.append(input({ id: 'uri' + idx, label: vt('f_address'), get: () => u.uri, set: (v) => { u.uri = v; }, mono: true, errKey: 'uri:' + idx, remove: { label: vt('e_uri_remove'), fn: () => { m.uris.splice(idx, 1); ed.errors = {}; rerender(); } } }), errLine('uri:' + idx));
      });
      g.append(addLink(vt('e_uri_add'), () => { m.uris.push({ src: null, uri: '', match: null }); rerender(); pop?.querySelector(`[name="uri${m.uris.length - 1}"]`)?.focus(); }));
      body.append(g);
    }
    g = group(vt('f_notes_label'), 'notes');
    g.append(input({ id: 'notes', label: vt('f_notes_label'), get: () => m.notes, set: (v) => { m.notes = v; }, textarea: true }));
    body.append(g);

    g = group(vt('e_fields'));
    m.fields.forEach((f, idx) => {
      const box = el('div', 'vt-cf');
      box.append(input({ id: 'cfn' + idx, label: vt('e_field_name'), get: () => f.name, set: (v) => { f.name = v; }, remove: { label: vt('e_field_remove'), fn: () => { m.fields.splice(idx, 1); rerender(); } } }));
      box.append(input({ id: 'cfv' + idx, label: vt('e_field_value'), get: () => f.value, set: (v) => { f.value = v; }, secret: f.type === FIELD_HIDDEN, mono: true }));
      g.append(box);
    });
    const addField = (type) => { m.fields.push({ src: null, name: '', value: '', type }); rerender(); pop?.querySelector(`[name="cfn${m.fields.length - 1}"]`)?.focus(); };
    g.append(addLink(vt('e_field_add_text'), () => addField(FIELD_TEXT)), addLink(vt('e_field_add_hidden'), () => addField(FIELD_HIDDEN)));
    body.append(g);

    const foot = el('div', 'vt-edit-foot');
    const err = el('p', 'vt-err', ed.error); err.setAttribute('role', 'alert');
    foot.append(err);
    if (ed.conflict) { const r = el('button', 'vt-btn', vt('e_reload')); r.type = 'button'; r.disabled = ed.busy; r.addEventListener('click', reloadAfterConflict); foot.append(r); }
    const cancel = el('button', 'vt-btn', vt('e_cancel')); cancel.type = 'button'; cancel.disabled = ed.busy; cancel.addEventListener('click', cancelEdit);
    const save = el('button', 'vt-btn vt-primary', ed.busy ? vt('e_saving') : vt('e_save')); save.type = 'submit'; save.disabled = ed.busy || ed.conflict;
    foot.append(cancel, save);
    form.addEventListener('submit', (e) => { e.preventDefault(); saveEdit(); });
    form.append(body, foot);
    out.push(form);
    return out;
  }

  // ---------- doing something with an item ----------
  async function guard() { if (s.touch()) return true; state.view = 'locked'; if (state.open) rerender(); return false; }

  /** Everything copied from the vault is taken off the clipboard again after 60 s, at once on lock and when the page goes (vault-clip.js, decision 11 e). */
  const clip = createClipboardGuard({ write: (text) => copyToDevice(text) });
  async function copyText(text) {
    const r = await copyToDevice(text);
    if (r?.ok) clip.wrote(text);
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
    const typed = typedText(text);                                  // the same check for RDP, VNC and SSH: a control character or too long means nothing is typed
    if (typed === null) { flash(vt('err.type_invalid'), 'danger'); return false; }
    let ok = false;
    try { ok = await target.type(typed); } catch (e) { flash(vtError(e), 'danger'); return false; }
    if (!ok) flash(vt('not_connected'), 'danger');
    return ok;
  }
  async function typeUser(item) {
    if (!(await guard())) return;
    const u = item.login?.username;
    if (!u) return flash(vt('no_user'));
    if (await typeInto(u)) { typedDone(); flash(vt('done_user')); }
  }
  /** The main action: the password into the session, then the current 2FA code to the clipboard with a toast (as the Bitwarden app). */
  async function typePassword(item) {
    if (!(await guard())) return;
    const pw = item.login?.password;
    if (!pw) return flash(vt('no_password'));
    if (!(await typeInto(pw))) return;
    typedDone();
    if (stripMode === 'prompt') strip?.hide();            // the question is answered; the row goes away until the next one
    let t = null;
    try { t = await s.totp(item); } catch (e) { flash(vt('done_typed') + '. ' + vtError(e), 'danger'); return; }
    if (!t) return flash(vt('done_typed'));
    if (await copyText(t.code)) showCodeToast(item, vt('done_typed_totp'), t); else showCodeToast(item, vt('done_typed') + '. ' + vt('copy_failed'), t, 'danger');
  }

  // ---------- the toast ----------
  function toastBox() {
    toastEl?.remove(); clearTimeout(toastTimer); clearInterval(toastTick); toastTick = null;
    const box = el('div', 'vt-toasts');
    if (phone() && stage) { box.classList.add('top'); box.style.top = Math.max(0, Math.round(stage.getBoundingClientRect().top - root.getBoundingClientRect().top)) + 8 + 'px'; }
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
    const code = first.code;                                                       // kept in this closure, not in the DOM (no data attribute for a script or an extension to read)
    const again = iconButton('copy', vt('copy_again'), async () => { if (!(await guard())) return; const ok = await copyText(code); if (ok) { line.textContent = vt('copied_totp'); } });
    t.append(body, codeEl, again);
    let until = Date.now() + first.secondsLeft * 1000;
    const paint = () => {
      const left_ = Math.ceil((until - Date.now()) / 1000);
      if (left_ <= 0) { endToast(); return; }
      left.textContent = vt('valid_for', { s: left_ });
    };
    codeEl.textContent = spaced(code);
    paint();
    toastTick = setInterval(paint, 1000);
  }

  // ---------- the session of the vault ----------
  s.on((kind) => {
    if (kind === 'locked') { clip.clear(); endToast(); }          // the 2FA code goes with the lock: no toast, no "copy again"
    if (kind === 'locked') { state.view = 'locked'; state.item = null; state.edit = null; state.step = 'login'; state.mode = s.pinAvailable() ? 'pin' : 'master'; state.error = ''; pinBuf = ''; closeMenu(); if (state.open) rerender(); }
    if (kind === 'unlocked' && state.open && state.view === 'locked' && !state.busy) unlockedNow();
    if (kind === 'items' && state.open && state.view !== 'locked' && state.view !== 'detail' && state.view !== 'edit') rerender();
    paintButton();
  });
  host.hooks({
    onOpen: ({ restore } = {}) => open(undefined, { focus: !restore && !(phone() && s.unlocked) }),      // on a phone the list opens without the soft keyboard
    onClose: () => close(false, true),
    canClose: () => { if (!(state.open && state.view === 'edit' && editDirty())) return true; pop?.querySelector('.vt-edit-foot button')?.focus(); return false; },
  });
  s.init().then((ok) => {
    state.ready = true;
    if (!ok && s.lastError) state.error = vtError(s.lastError);
    if (state.open && ok && state.view === 'locked') { unlockedNow(); }
    else if (state.open) rerender();
    paintButton();
  }).catch(() => { state.ready = true; });
  restartTick();
  syncStrip();
  if (host.isOpen()) open(undefined, { focus: false });          // the panel was opened before this script was there
  addEventListener('pagehide', () => { try { s.cancelPending(); } catch { /* egal */ } clip.clear(); });
  addEventListener('focus', () => { clip.retry(); });
  addEventListener('storage', (e) => s.storageChanged(e));      // another tab locked (or cleared the session or the PIN): lock here too

  /** The terminal saw a question for a password: on a phone the row of pills comes up by itself. */
  const prompt = () => { if (phone()) { syncStrip(); strip?.prompt(); paintButton(); } };
  return { open, close, session: s, state, prompt };
}
