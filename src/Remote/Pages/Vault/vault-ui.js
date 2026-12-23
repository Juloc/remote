/* =====================================================================
 * The vault in a session page (Vaultwarden, decision 8 and 11), shown in the side panel the page gives (side-panel.js, decision 38; the button "Tresor" is the page's), the same on a phone and a computer
 * (decision 41): locked (vault-lock-view.js), the entries (vault-list-view.js), one entry in full (vault-detail-view.js), editing (vault-edit-view.js, decision 13), and over the picture the one suggestion
 * when a password is asked for (vault-suggest.js). What is typed or copied goes through vault-actions.js.
 * Everything a person reads is set with textContent, every text comes from #vt-texts (vault-i18n.js): SEC-05, I18N-01. The session page gives the target (is it connected, how to type into it) and what to do to
 * remember an item for the connection; this module knows nothing of RDP, VNC or SSH.
 * On a phone (a narrow screen or a finger, vault-phone-logic.js) the panel is a sheet from below with touch sizes.
 * ===================================================================== */
import { VaultSession } from './vault-session.js';
import { vt, vtError } from './vault-i18n.js';
import { el, iconButton, find } from './vault-icons.js';
import { MEDIA_QUERY, isPhone } from './vault-phone-logic.js';
import { createSuggestion, unlockMode, spaced } from './vault-ui-logic.js';
import { createActions } from './vault-actions.js';
import { createToasts } from './vault-toast.js';
import { createEditor } from './vault-edit-view.js';
import { listView } from './vault-list-view.js';
import { detailView } from './vault-detail-view.js';
import { lockView } from './vault-lock-view.js';
import { mountSuggestion } from './vault-suggest.js';

const SLOW_TICK_MS = 20000;

/**
 * @param {{root: HTMLElement, host: {body: HTMLElement, open: () => boolean, close: () => boolean, done: () => void, isOpen: () => boolean, hasFocus: () => boolean, hooks: (h: object) => void, setBadge: (n: number) => void, setActions: (...n: Node[]) => void},
 *   config: {origin: string, host: string, port: number, kind: string, user: string, itemId: string, name: string},
 *   target: {connected: () => boolean, type: (text: string) => Promise<boolean>, focus: () => void}, remember: (id: string|null) => Promise<boolean>, session?: VaultSession,
 *   stage?: HTMLElement, onSecret?: (text: string) => any, write?: (text: string) => Promise<{ok: boolean}|undefined>}} o
 *   stage: the picture or the terminal (the suggestion sits on its lower edge); onSecret: see vault-actions.js.
 */
export function mountVault({ root, host, config, target, remember, session, stage, onSecret, write }) {
  const s = session ?? new VaultSession({ baseUrl: config.origin, person: root.dataset.vaultPerson || '' })   // the page names the signed-in person: the vault is bound to them;
  const server = (() => { try { return new URL(config.origin).host; } catch { return ''; } })();
  const state = { open: false, view: 'locked', item: null, from: 'list', edit: null, query: '', unfolded: undefined, more: null, mode: 'master', step: 'login', error: '', busy: false, ready: false, fromSuggest: false, remembered: config.itemId || '', shown: new Set() };
  let pop = null, pinDigits = '', tickTimer = 0, keyHandler = null, held = false, lockButton = null;
  const target$ = () => ({ host: config.host, port: Number(config.port) || undefined, protocol: config.kind, user: config.user });
  const matches = () => (s.unlocked ? s.matches(target$(), state.remembered) : []);
  const mq = typeof matchMedia === 'function' ? matchMedia(MEDIA_QUERY) : null;
  const phone = () => isPhone(mq);
  const popClass = () => 'vt-pop' + (phone() ? ' vt-sheet' : '') + (state.view === 'edit' ? ' vt-editing' : '');
  const toasts = createToasts({ root, stage, phone });
  const logic = createSuggestion();
  const lockedMode = () => unlockMode({ pin: s.pinAvailable(), biometric: s.biometricAvailable() });

  /** Something went into the session: a sheet of the phone goes away, the panel beside the picture stays and the keyboard goes to the machine. */
  const done = () => {
    if (state.open) host.done();
    if (!phone()) target.focus();
  };
  function locked() { state.view = 'locked'; if (state.open) rerender(); }
  const act = createActions({ session: s, target, toasts, onSecret, write, locked, done, answered: () => { logic.answered(); suggestion.paint(); } });

  // ---------- the 2FA codes that are shown: made once, painted every second ----------
  const codes = createCodes(s);

  const ctx = {
    s, state, config, server, remember, matches, act, codes, flash: (t, k) => toasts.flash(t, k),
    pop: () => pop, rerender: () => render(false), render, run, focusLocked,
    pin: { get: () => pinDigits, set: (v) => { pinDigits = v; } },
    keys: (fn) => { keyHandler = fn; },
    showDetail, toList,
  };
  ctx.editor = createEditor(ctx);
  const suggestion = mountSuggestion({
    root, stage, logic, phone,
    state: () => ({ ready: state.ready, unlocked: s.unlocked, hits: matches().filter((h) => h.item.login?.password) }),
    insert: (item) => act.typePassword(item),
    unlock: () => { state.fromSuggest = true; if (state.open) { state.view = 'locked'; render(true); } else open(); },
    leave: () => target.focus(),
  });

  /** How many entries fit this connection stands on the button "Tresor"; the suggestion follows. */
  function paintButton() {
    host.setBadge(s.unlocked ? matches().length : 0);
    suggestion.paint();
  }
  /** The layout changed: what is open stays, with the entry being edited, in the sizes of the other layout. */
  mq?.addEventListener?.('change', () => { if (pop) render(false); suggestion.paint(); });

  // ---------- open and close ----------
  /** `focus`: the keyboard goes to the vault (not when the panel came back by itself). */
  function open({ focus = true } = {}) {
    if (state.open) return;
    state.open = true;
    if (!host.open()) { state.open = false; return; }
    state.query = ''; state.error = ''; state.unfolded = undefined; state.more = null; state.item = null; state.edit = null; pinDigits = '';
    state.view = s.unlocked ? 'list' : 'locked';
    state.mode = lockedMode();
    pop = el('div', popClass()); pop.tabIndex = -1;
    pop.addEventListener('pointerdown', () => { if (s.unlocked) s.touch(); });
    pop.addEventListener('keydown', onKey);
    pop.addEventListener('copy', onCopy);
    host.body.replaceChildren(pop);
    render(focus);
    restartTick();
    paintButton();
  }
  /** `force`: also a form with changes. Otherwise closing the panel or showing another one does not throw the changes away. */
  function close(focus, force) {
    if (!state.open) return;
    if (!force && state.view === 'edit' && ctx.editor.dirty()) return;
    state.open = false; state.edit = null; state.fromSuggest = false; lockButton = null;
    codes.stop();
    pop?.remove(); pop = null; pinDigits = ''; keyHandler = null;
    host.setActions();
    state.shown.clear();
    restartTick();
    paintButton();
    host.close();
    if (focus) target.focus();
  }
  function onKey(e) {
    if (e.key === 'Escape') {
      e.preventDefault(); e.stopPropagation();
      if (state.view === 'edit') { if (!ctx.editor.dirty()) ctx.editor.cancel(); }          // a form with changes is left by "Abbrechen" only
      else if (state.view === 'detail') toList('show:' + state.item.id);
      else close(true);
      return;
    }
    if (state.view === 'locked') keyHandler?.(e);
  }
  /** Marked text of the vault copied by hand (a note, a value shown): the same way as every copy, so the hook hears of it first. */
  function onCopy(e) {
    if (state.view === 'locked' || e.target?.name === 'q') return;
    const field = e.target?.tagName === 'INPUT' || e.target?.tagName === 'TEXTAREA';
    const text = field ? e.target.value.slice(e.target.selectionStart, e.target.selectionEnd) : String(globalThis.getSelection?.() ?? '');
    if (!text) return;
    e.preventDefault();
    act.copyField(text, 'no_value');
  }

  // ---------- one second: the lock ----------
  function restartTick() {
    clearInterval(tickTimer);
    tickTimer = setInterval(tick, state.open ? 1000 : SLOW_TICK_MS);
    tickTimer.unref?.();
  }
  function tick() {
    s.expirePending();                                // a half-done two-step login does not outlive its 5 minutes, locked or not
    if (!s.unlocked) return;
    if (s.checkLock()) return;                        // locked in another tab, or the entry is gone: a missing entry never means "never"
    if (s.msUntilLock() === 0) { s.lockNow(); return; }
    paintLockButton();
  }
  function lockText() {
    const ms = s.msUntilLock();
    const { timeoutMinutes } = s.lock.settings();
    if (ms === null) return timeoutMinutes === 'browser' ? vt('lock_browser') : vt('lock_never');
    return ms < 60000 ? vt('lock_soon') : vt('lock_in', { n: Math.ceil(ms / 60000) });
  }

  // ---------- the lock button in the head of the panel ----------
  function paintLockButton() { if (lockButton) lockButton.title = vt('lock_now') + ' (' + lockText() + ')'; }
  function headActions() {
    if (!s.unlocked || state.view === 'locked' || state.view === 'edit') { lockButton = null; host.setActions(); return; }
    if (!lockButton) {
      lockButton = iconButton('lock', vt('lock_now'), () => { s.lockNow(); focusLocked(); }, 'btn ghost icon-only');
      host.setActions(lockButton);
    }
    paintLockButton();
  }

  // ---------- rendering ----------
  /** Draws the view again. The focus stays on what it was on (by its key or name); `focusFirst` puts it on the first thing to do. */
  function render(focusFirst) {
    if (!pop) return;
    const active = document.activeElement;
    const had = !!active && !!find(pop, (n) => n === active);        // a list drawn again by itself never takes the keyboard from the machine
    const key = had ? active.dataset?.f || (active.name ? 'name:' + active.name : null) : null;
    keyHandler = null;
    codes.stop();
    pop.className = popClass();
    const views = state.view === 'locked' ? lockView(ctx) : state.view === 'detail' ? detailView(ctx) : state.view === 'edit' ? ctx.editor.view() : listView(ctx);
    pop.replaceChildren(...views);
    headActions();
    paintButton();
    if (focusFirst) focusStart();
    else if (had) { const want = key && find(pop, (n) => !n.disabled && (n.dataset?.f === key || 'name:' + n.name === key)); (want || pop).focus({ preventScroll: true }); }
  }
  const rerender = () => render(false);
  /** Where one begins: a field to type into; the PIN pad takes digits on the vault itself; on a phone the list opens without the soft keyboard. */
  function focusStart() {
    const first = state.view === 'locked' || state.view === 'edit' || (state.view === 'list' && !phone())
      ? find(pop, (n) => n.tagName === 'INPUT' && !n.disabled) : state.view === 'detail' ? find(pop, (n) => n.dataset?.f === 'back') : null;
    (first || pop).focus({ preventScroll: true });
  }
  function focusLocked() { if (pop) focusStart(); }

  function toList(focusKey) {
    state.view = 'list'; state.item = null; state.shown.clear();
    render(false);
    (find(pop, (n) => n.dataset?.f === focusKey) || pop)?.focus({ preventScroll: true });
  }
  function showDetail(item) {
    if (!pop) return;
    state.item = item; state.shown.clear(); state.edit = null; state.view = 'detail';
    render(true);
  }

  /** What follows a successful unlock: asked for by the suggestion, the panel goes away again and the suggestion is there; else the entries show. */
  function unlockedNow() {
    state.step = 'login'; state.error = ''; pinDigits = '';
    const back = state.fromSuggest && logic.asking() && matches().some((h) => h.item.login?.password);
    state.fromSuggest = false;
    if (back) { close(!phone()); return; }
    state.view = 'list';
    render(held || host.hasFocus());
    held = false;
  }

  async function run(action) {
    held = host.hasFocus();
    state.busy = true; state.error = ''; rerender();
    try {
      const r = await action();
      state.busy = false;
      if (r?.status === 'two_factor') { state.step = 'code'; state.provider = r.provider; rerender(); focusLocked(); return; }
      unlockedNow();
    } catch (e) {
      state.busy = false;
      const code = e?.code;
      state.error = vtError(e);
      pinDigits = '';
      if (code === 'vault.pin_reset') state.mode = 'master';
      if (code === 'vault.two_factor_failed') state.step = 'code'; else if (state.step === 'code') state.step = 'login';
      rerender();
      focusLocked();
    }
  }

  // ---------- the session of the vault ----------
  s.on((kind) => {
    if (kind === 'locked') {
      act.clip.clear(); toasts.end(); codes.forgetAll();          // the 2FA code goes with the lock: no toast, no "copy again"
      state.view = 'locked'; state.item = null; state.edit = null; state.step = 'login'; state.mode = lockedMode(); state.error = ''; pinDigits = '';
      if (state.open) rerender();
    }
    if (kind === 'unlocked' && state.open && state.view === 'locked' && !state.busy) unlockedNow();
    if (kind === 'items' && state.open && state.view === 'list') rerender();
    paintButton();
  });
  host.hooks({
    onOpen: ({ restore } = {}) => open({ focus: !restore }),
    onClose: () => close(false, true),
    canClose: () => { if (!(state.open && state.view === 'edit' && ctx.editor.dirty())) return true; find(pop, (n) => n.dataset?.f === 'cancel')?.focus(); return false; },
  });
  s.init().then((ok) => {
    state.ready = true;
    if (!ok && s.lastError) state.error = vtError(s.lastError);
    if (state.open && ok && state.view === 'locked') unlockedNow();
    else if (state.open) { state.mode = lockedMode(); rerender(); }
    paintButton();
  }).catch(() => { state.ready = true; paintButton(); });
  restartTick();
  if (host.isOpen()) open({ focus: false });          // the panel was opened before this script was there
  addEventListener('pagehide', () => { try { s.cancelPending(); } catch { /* egal */ } act.clip.clear(); });
  addEventListener('focus', () => { act.clip.retry(); });
  addEventListener('storage', (e) => s.storageChanged(e));      // another tab locked (or cleared the session or the PIN): lock here too

  /** Something asks for a password (the terminal's cursor line; a picture has no way to notice yet): the suggestion comes. */
  const prompt = () => { logic.prompt(); paintButton(); };
  /** Nothing asks any more. */
  const promptOver = () => { logic.over(); state.fromSuggest = false; paintButton(); };
  const promptAgain = () => { logic.again(); paintButton(); };
  const promptAnswered = () => { logic.answered(); paintButton(); };
  return { open, close, session: s, state, prompt, promptAgain, promptAnswered, promptOver };
}

/** The codes of the entries that are on screen: made once each, kept until they run out, painted every second while something shows one. Nothing outside the memory of the page. */
function createCodes(s) {
  const made = new Map(), live = new Map();          // id -> {code, until}; paint function -> {item, where}
  let timer = null;
  async function paint(fn, item) {
    let c = made.get(item.id);
    if (!c || Date.now() >= c.until) {
      try { const t = await s.totp(item); if (!t || !live.has(fn)) return; c = { code: t.code, until: Date.now() + t.secondsLeft * 1000 }; made.set(item.id, c); }
      catch (e) { if (live.has(fn)) fn('', 0, vtError(e)); return; }
    }
    fn(spaced(c.code), Math.max(0, Math.ceil((c.until - Date.now()) / 1000)));
  }
  function stop() { clearInterval(timer); timer = null; live.clear(); }
  return {
    stop,
    /** `fn(code, seconds, error)` now and every second, until `where` is drawn again. */
    show(item, where, fn) {
      live.set(fn, { item, where });
      timer ??= setInterval(() => { for (const [f, v] of live) paint(f, v.item); }, 1000);
      timer.unref?.();
      paint(fn, item);
    },
    forget(where) { for (const [fn, v] of live) if (v.where === where) live.delete(fn); },
    forgetAll() { stop(); made.clear(); },
  };
}
