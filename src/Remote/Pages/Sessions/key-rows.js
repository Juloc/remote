/* =====================================================================
 * The keys of the picture on a phone (RDP, VNC), version 2 (docs/PLAN-SESSION-UI.md): the bottom row that is always there (Esc, Strg, Tab, zoom out, zoom in, the menu, the unfold) and one grid of the useful keys that
 * unfolds above it, with "Tasten bearbeiten" at its end. A key is a combination ("ctrl+c"), a shortcut (a row of combinations), a text snippet, a hold key (Ctrl, Alt, Shift, Win: tap once = the next key or click, twice = held, again = off;
 * keys-sticky.js) or an action of the page. In edit mode a tap opens the editor (change, delete, move) and the "+" adds a key. Moved from JulOS (app.js, "Tasten"); written as DOM nodes (SEC-05).
 *
 * Where it is kept: in this browser (localStorage), and for the person on the server, so it is the same on every device (key-sync.js, docs/DECISIONS.md, 35). The layout is versioned: the first time version 2 finds a layout of version 1 it is migrated once, the person's own keys kept (migrateRows).
 * ===================================================================== */
import { t } from './i18n.js';
import { el, door } from './session-core.js';
import { createKeySync } from './key-sync.js';
import { icon } from './sicons.js';
import { StickyMods } from './keys-sticky.js';
import { actionChoices } from './key-actions.js';
import { DEFAULT_COMBO_ITEMS, comboItems } from './combos.js';
import { barModel } from './key-sets.js';
import { charKeysym, parseChord, parseSequence, sequenceOps, heldAfter, textOps, chunk, TEMPLATES, validateKeyDef, keyApplies, looksLikeSecret } from './keys-shortcuts.js';

const STORE = 'rs.keyrows.v2', OLD_STORE = 'rs.keyrows.v1', OPEN_STORE = 'rs.rows.expanded';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const item = (label, type, value) => ({ label, type, value });
const act = (label, action) => item(label, 'action', action);

/** Key labels that are names on a keyboard, so they are the same in every language (the words are looked up: LABEL_KEYS). */
export const DEFAULT_ROWS = [
  { id: 'keys', items: [
    item('Alt', 'mod', 'alt'), item('Shift', 'mod', 'shift'), item('Win', 'mod', 'super'),
    item('←', 'chord', 'left'), item('↑', 'chord', 'up'), item('↓', 'chord', 'down'), item('→', 'chord', 'right'),
    item('↵', 'chord', 'enter'), item('⌫', 'chord', 'backspace'), item('Del', 'chord', 'delete'),
    item('Home', 'chord', 'home'), item('End', 'chord', 'end'),
    ...DEFAULT_COMBO_ITEMS] },       // the combinations carry a scope (combos.js): a picture and a terminal each see theirs; the PC band's Combos menu lists the same keys
  { id: 'bar', fixed: true, items: [
    item('Esc', 'chord', 'esc'), item('Ctrl', 'mod', 'ctrl'), item('Tab', 'chord', 'tab'),
    act('zoomout', 'zoomout'), act('zoomin', 'zoomin'), act('menu', 'menu'), act('rows', 'rows')] },       // the clipboard and the device keyboard are buttons under this row (38)
];
/** The layout of version 1: what was a default there is not an own key. */
const OLD_DEFAULT_IDS = new Set(['mod|alt', 'mod|shift', 'mod|super', 'chord|left', 'chord|up', 'chord|down', 'chord|right', 'chord|enter', 'chord|backspace', 'chord|delete', 'chord|home', 'chord|end', 'chord|pageup', 'chord|pagedown', 'chord|shift+tab',
  'chord|ctrl+c', 'chord|ctrl+v', 'chord|ctrl+x', 'chord|ctrl+a', 'chord|ctrl+z', 'chord|ctrl+f', 'chord|alt+tab', 'chord|alt+f4', 'chord|ctrl+alt+delete',
  'action|keyboard', 'action|pastetext', 'action|clip', 'action|sendfile', 'action|photo', 'action|fullscreen', 'chord|esc', 'mod|ctrl', 'chord|tab']);
const identity = (k) => `${k.type}|${String(k.value).toLowerCase()}`;
const clone = (o) => JSON.parse(JSON.stringify(o));
const ownOf = (items) => items.filter((k) => !OLD_DEFAULT_IDS.has(identity(k)));

/** A saved layout is only taken when its parts are the ones this script knows (the fixed bar and the grid); anything else is the default. */
export function normalizeRows(saved) {
  if (!Array.isArray(saved) || !saved.some((r) => r && r.fixed) || !saved.some((r) => r && r.id === 'keys')) return null;
  const ok = (k) => k && typeof k.label === 'string' && typeof k.value === 'string' && ['chord', 'seq', 'text', 'mod', 'action'].includes(k.type);
  return saved.filter((r) => r && typeof r.id === 'string' && Array.isArray(r.items)).map((r) => ({ id: r.id, fixed: !!r.fixed, ...(typeof r.title === 'string' ? { title: r.title } : {}), items: r.items.filter(ok) }));
}

/**
 * Version 1 had a fixed bar and three groups (keys, combos, functions); version 2 has the new bar and one grid. The new default plus the person's own keys: those of the groups go to the grid, those of the old bar are
 * appended to the new bar. Anything the old defaults had is dropped (the new ones replace it). Returns null for something that is not a layout of version 1.
 */
export function migrateRows(saved) {
  if (!Array.isArray(saved) || !saved.some((r) => r && r.fixed) || !['keys', 'combos', 'funcs'].every((id) => saved.some((r) => r && r.id === id))) return null;
  const ok = (k) => k && typeof k.label === 'string' && typeof k.value === 'string' && ['chord', 'seq', 'text', 'mod', 'action'].includes(k.type);
  const rows = clone(DEFAULT_ROWS);
  for (const r of saved) {
    if (!r || !Array.isArray(r.items)) continue;
    const own = ownOf(r.items.filter(ok));
    rows.find((x) => x.id === (r.fixed ? 'bar' : 'keys')).items.push(...own);
  }
  return rows;
}
export function loadRows(storage = localStorage) {
  try {
    const raw = storage.getItem(STORE);
    if (raw) { const r = normalizeRows(JSON.parse(raw).rows); if (r) return r; }
    else {
      const old = storage.getItem(OLD_STORE);
      const m = old ? migrateRows(JSON.parse(old)) : null;
      if (m) { saveRows(m, storage); return m; }                         // once: from now on the new key is the layout
    }
  } catch { /* the default */ }
  return clone(DEFAULT_ROWS);
}
export function saveRows(rows, storage = localStorage) { try { storage.setItem(STORE, JSON.stringify({ v: 2, rows })); } catch { /* the rows stay for this page only */ } }
export const loadExpanded = (storage = localStorage) => { try { return storage.getItem(OPEN_STORE) === '1'; } catch { return false; } };
const saveExpanded = (on, storage) => { try { storage.setItem(OPEN_STORE, on ? '1' : '0'); } catch { /* this page only */ } };

const GROUP_TITLE = { keys: 'rs.js.keyrows.g_keys', bar: 'rs.js.keyrows.g_bar' };
/** The default labels that are words are shown in the language of the page (a label the person typed stays as it is). */
const LABEL_KEYS = { Ctrl: 'rs.js.keyrows.l_ctrl', 'Ctrl+C': 'rs.js.keyrows.l_ctrl_c', 'Ctrl+V': 'rs.js.keyrows.l_ctrl_v', 'Ctrl+Z': 'rs.js.keyrows.l_ctrl_z', 'Ctrl+X': 'rs.js.keyrows.l_ctrl_x', 'Ctrl+A': 'rs.js.keyrows.l_ctrl_a', 'Ctrl+F': 'rs.js.keyrows.l_ctrl_f', 'Ctrl+D': 'rs.js.keyrows.l_ctrl_d',
  'Ctrl+L': 'rs.js.keyrows.l_ctrl_l', 'Ctrl+R': 'rs.js.keyrows.l_ctrl_r', 'Ctrl+Shift+T': 'rs.js.keyrows.l_ctrl_shift_t', Del: 'rs.js.keyrows.l_del', Home: 'rs.js.keyrows.l_home', End: 'rs.js.keyrows.l_end',
  'Paste text': 'rs.js.keyrows.l_paste', Clipboard: 'rs.js.keyrows.l_clip', 'Send file': 'rs.js.keyrows.l_file', Photo: 'rs.js.keyrows.l_photo' };
const labelOf = (def) => (def.key ? t(def.key) : Object.hasOwn(LABEL_KEYS, def.label) ? t(LABEL_KEYS[def.label]) : def.label);
/** The actions of the bottom row that are drawn as an icon (the label is the name for a screen reader). */
const ACTION_ICON = { zoomout: ['zoom-out', 'rs.js.zoom_out'], zoomin: ['zoom-in', 'rs.js.zoom_in'], clip: ['clip', 'rs.js.clipboard'], menu: ['more', 'rs.js.menu'], rows: ['up', 'rs.js.more_keys'], keyboard: ['keyboard', 'rs.js.device_keyboard'] };
const rowTitle = (r) => (r.title !== undefined ? r.title : GROUP_TITLE[r.id] ? t(GROUP_TITLE[r.id]) : r.id);

/** A small sheet with a question; resolves true on yes. */
function ask(title, text, yes) {
  return new Promise((resolve) => {
    const d = el('dialog', 'sheet blocking rs-ask'); let answer = false;
    const row = el('div', 'cacts');
    const ok = el('button', 'btn go', yes), no = el('button', 'btn', t('rs.js.keyrows.cancel'));
    ok.type = no.type = 'button';
    ok.addEventListener('click', () => { answer = true; d.close(); }); no.addEventListener('click', () => d.close());
    row.append(ok, no);
    const body = el('div', 'sheet-body'); body.append(el('p', 'sheet-title', title), el('p', '', text), row);
    d.append(body);
    d.addEventListener('close', () => { d.remove(); resolve(answer); });
    document.body.append(d); d.showModal();
  });
}

export class KeyRows {
  /**
   * @param {{kind: string, connId: string, down: (sym:number)=>void, up: (sym:number)=>void, actions: Record<string, ()=>void>, say: (text:string)=>void, host?: HTMLElement, storage?: Storage}} o
   * down/up press and release a key of the remote machine; actions are the named things the page can do ("keyboard", "clip", "menu", "zoomin", "zoomout", "rows", "pastetext", ...). host: where the editor's sheets go (the session element).
   */
  constructor(o) {
    this.o = o; this.storage = o.storage || localStorage;
    this.rows = loadRows(this.storage);
    this.barRoot = el('div', 'keysrow'); this.barRoot.setAttribute('role', 'toolbar');
    this.gridRoot = el('div', 'rows'); this.gridRoot.setAttribute('role', 'group');
    this.sticky = new StickyMods({ down: (s) => this.alive() && o.down(s), up: (s) => this.alive() && o.up(s), changed: () => this.paint() });
    this.chain = Promise.resolve();
    this.expanded = loadExpanded(this.storage); this.editing = false; this.live = true;
    this.fit = null; this.fitOn = true; this.page = 0;          // the set that fits the program in front (key-sets.js)
    this.fitLabel = el('p', 'keysfor'); this.fitLabel.hidden = true;
    let swipe = null;
    this.barRoot.addEventListener('touchstart', (e) => { swipe = e.touches.length === 1 ? e.touches[0].clientX : null; }, { passive: true });
    this.barRoot.addEventListener('touchend', (e) => {
      const dx = swipe === null ? 0 : (e.changedTouches?.[0]?.clientX ?? swipe) - swipe, b = this.barRoot;
      swipe = null;
      // a row that still scrolls that way scrolls; at its end the swipe turns the page
      if ((dx < -60 && b.scrollLeft + b.clientWidth >= b.scrollWidth - 1) || (dx > 60 && b.scrollLeft <= 0)) this.turnPage();
    }, { passive: true });
    this.onToggle = () => {}; this.onPaint = () => {}; this.onChange = () => {};
    this.editorOpen = false;
    this.paint();
  }

  /** The set that fits now (null: none) and whether the person wants it. */
  setFit(fit, on = this.fitOn) {
    const same = on === this.fitOn && (fit?.id ?? '') === (this.fit?.id ?? '') && (fit?.name ?? '') === (this.fit?.name ?? '');
    if (same) return;
    if ((fit?.id ?? '') !== (this.fit?.id ?? '')) this.page = 0;
    this.fit = fit; this.fitOn = on; this.paint(); this.onToggle(this.expanded);
  }
  turnPage() {
    if (!this.pages || this.pages < 2) return;
    this.page = this.page ? 0 : 1; this.paint(); this.barRoot.scrollLeft = 0; this.onToggle(this.expanded);
  }
  alive() { return this.live; }
  destroy() { this.live = false; this.sticky.releaseAll(); }
  /** After a reconnect or when the session goes: nothing may stay held on the remote machine. */
  releaseMods(force = false) { this.sticky.releaseAll(force); }
  /** A key of the device or a tap on the picture went out: a modifier meant for one key is let go. */
  used() { this.sticky.consume(); }
  enqueue(fn) { this.chain = this.chain.then(fn).catch(() => {}); return this.chain; }
  /** The grid above the bottom row is open or folded (kept in this browser). */
  setExpanded(on) { this.expanded = !!on; if (!on) this.editing = false; saveExpanded(this.expanded, this.storage); this.paint(); this.onToggle(this.expanded); }

  /* ---------- doing what a key says ---------- */
  chord(syms, gap = 12) {
    return this.enqueue(async () => {
      for (const s of syms) { this.o.down(s); await sleep(gap); }
      for (const s of [...syms].reverse()) { this.o.up(s); await sleep(gap); }
      this.sticky.consume();
    });
  }
  sequence(value) {
    const ops = sequenceOps(parseSequence(value));
    return this.enqueue(async () => {
      let done = 0;
      try {
        for (const op of ops) {
          if (!this.live) break;
          if (op.op === 'wait') await sleep(op.ms); else if (op.op === 'down') this.o.down(op.sym); else this.o.up(op.sym);
          done++;
        }
      } finally { for (const sym of heldAfter(ops, done).reverse()) this.o.up(sym); this.sticky.consume(); }
    });
  }
  async type(text) {
    const { keys, truncated } = textOps(text);
    if (truncated) this.o.say(t('rs.js.keyrows.truncated'));
    for (const part of chunk(keys, 20)) {
      await this.enqueue(async () => {
        for (const k of part) { this.o.down(k.sym); await sleep(6); this.o.up(k.sym); await sleep(4); this.sticky.consume(); }
      });
    }
  }
  run(def) {
    try {
      if (def.type === 'chord') this.chord(parseChord(def.value));
      else if (def.type === 'seq') this.sequence(def.value);
      else if (def.type === 'text') this.type(def.value);
      else if (def.type === 'mod') this.sticky.tap(def.value, performance.now());
      else if (def.type === 'action' && this.o.actions[def.value.toLowerCase()]) this.o.actions[def.value.toLowerCase()]();
    } catch (e) { this.o.say(e && e.message ? e.message : t('rs.js.keyrows.bad_key')); }
  }

  /* ---------- drawing ---------- */
  save() { saveRows(this.rows, this.storage); this.onChange(); }
  /** Rows that came from the server (another device): kept here and drawn, not sent back. */
  take(rows) { this.rows = clone(rows); saveRows(this.rows, this.storage); this.paint(); }
  keyButton(def, r, i) {
    const known = def.type === 'action' ? ACTION_ICON[def.value.toLowerCase()] : null;
    const b = el('button', 'btn', known ? '' : labelOf(def)); b.type = 'button';
    if (known) {
      const name = def.value.toLowerCase() === 'rows' && this.expanded ? 'down' : known[0];
      b.append(icon(name)); b.setAttribute('aria-label', t(known[1]));
      if (def.value.toLowerCase() === 'rows') { b.setAttribute('aria-pressed', String(this.expanded)); b.dataset.act = 'rows'; }
      else b.dataset.act = def.value.toLowerCase();
      if (def.value.toLowerCase() === 'menu' || def.value.toLowerCase() === 'clip') b.dataset.sheetToggle = '1';
    }
    if (def.type === 'mod') { const s = this.sticky.get(def.value); if (s !== 'off') b.classList.add(s === 'lock' ? 'lock' : 'once'); b.setAttribute('aria-pressed', String(s !== 'off')); }
    if (this.editing) b.classList.add('edit-mode');
    b.addEventListener('pointerdown', (e) => e.preventDefault());             // a tap on a key must not take the focus from the picture or the device keyboard
    b.addEventListener('click', () => (this.editing && r !== undefined ? this.edit(r, i) : this.run(def)));
    return b;
  }
  paint() {
    const kind = this.o.kind, connId = this.o.connId;
    const view = (r) => r.items.map((def, i) => ({ def, i })).filter((x) => this.editing || keyApplies(x.def, { kind, connId }));
    const bar = this.rows.findIndex((r) => r.fixed), keys = this.rows.findIndex((r) => r.id === 'keys');
    // the bottom row: always there
    const own = view(this.rows[bar]);
    const shown = barModel({ own: own.map((x) => x.def), defaults: DEFAULT_ROWS.find((r) => r.fixed).items, fit: this.editing ? null : this.fit, on: this.fitOn, page: this.page });
    this.pages = shown.pages;
    const barNodes = shown.fitted ? shown.items.map((def) => this.keyButton(def)) : own.map(({ def, i }) => this.keyButton(def, this.editing ? bar : undefined, i));
    if (shown.pages > 1) {
      const turn = el('button', 'btn keyspage'); turn.type = 'button';
      turn.append(icon(shown.page ? 'left' : 'right'));
      turn.setAttribute('aria-label', shown.page ? t('rs.js.fit.own') : t('rs.js.fit.for', { name: this.fit.name }));
      turn.addEventListener('pointerdown', (e) => e.preventDefault());
      turn.addEventListener('click', () => this.turnPage());
      barNodes.unshift(turn);
    }
    this.fitLabel.hidden = !shown.name;
    this.fitLabel.textContent = shown.name ? t('rs.js.fit.for', { name: shown.name }) : '';
    this.barRoot.replaceChildren(...barNodes);
    // the grid: only while unfolded
    this.gridRoot.hidden = !this.expanded;
    const grid = el('div', 'kgrid');
    for (const r of this.rows.map((row, ri) => ({ row, ri })).filter((x) => !x.row.fixed)) {
      for (const { def, i } of view(r.row)) grid.append(this.keyButton(def, r.ri, i));
    }
    if (this.editing) { const add = el('button', 'btn add', '+'); add.type = 'button'; add.setAttribute('aria-label', t('rs.js.keyrows.add')); add.addEventListener('click', () => this.edit(keys, -1)); grid.append(add); }
    const edit = el('button', 'btn edit' + (this.editing ? ' go' : ''), ''); edit.type = 'button'; edit.setAttribute('aria-pressed', String(this.editing));
    edit.append(icon(this.editing ? 'check' : 'edit'), document.createTextNode(this.editing ? t('rs.js.keyrows.done') : t('rs.js.keyrows.edit')));
    edit.addEventListener('click', () => { this.editing = !this.editing; this.paint(); });
    if (!this.editing) grid.append(edit);                   // while editing the sign at the top has the Done button
    const nodes = [grid];
    this.barRoot.classList.toggle('editing', this.editing);
    if (this.editing) {
      // the sign that edit mode is on (the keys of the bottom row open the editor too, so the sign says so)
      const sign = el('div', 'editsign'); sign.setAttribute('role', 'status');
      const words = el('div', 'edwords'); words.append(el('b', '', t('rs.js.keyrows.editing')), el('span', '', t('rs.js.keyrows.editing_help')));
      const done = el('button', 'btn go', t('rs.js.keyrows.done')); done.type = 'button';
      done.addEventListener('click', () => { this.editing = false; this.paint(); });
      sign.append(icon('edit'), words, done);
      nodes.unshift(sign);
    }
    if (this.editing) {
      const reset = el('button', 'btn', t('rs.js.keyrows.reset')); reset.type = 'button';
      reset.addEventListener('click', () => this.resetAll());
      nodes.push(reset);
    }
    this.gridRoot.replaceChildren(...nodes);
    this.onPaint();
  }

  /** Asks, then puts the default keys back (the phone's editor and the PC band's Combos menu both). */
  async resetAll() {
    if (!(await ask(t('rs.js.keyrows.reset'), t('rs.js.keyrows.reset_text'), t('rs.js.keyrows.reset')))) return;
    this.rows = clone(DEFAULT_ROWS); try { this.storage.removeItem(STORE); } catch { /* none */ } this.paint(); this.onChange();
  }
  labelOf(def) { return labelOf(def); }
  /** The combinations this kind of connection sees (the same keys as the phone's grid): [{ def, ri, i }]. */
  combos() { return comboItems(this.rows, { kind: this.o.kind, connId: this.o.connId }); }
  /** A new combination goes to the grid, like a new key of the phone editor. */
  newCombo() { this.edit(this.rows.findIndex((r) => r.id === 'keys'), -1); }

  /* ---------- the editor of one key ---------- */
  edit(ri, i) {
    const row = this.rows[ri], def = i >= 0 ? row.items[i] : { label: '', type: 'chord', value: '' };
    const d = el('dialog', 'sheet blocking rs-edit'), form = el('div', 'rs-form');
    const field = (label, node) => { const w = el('div', 'field'); const id = 'kf' + Math.random().toString(36).slice(2, 8); node.id = id; node.classList.add(node.tagName === 'SELECT' ? 'select' : 'input'); const lb = el('label', '', label); lb.htmlFor = id; w.append(lb, node); form.append(w); return node; };
    const label = field(t('rs.js.keyrows.f_label'), el('input')); label.maxLength = 24; label.value = def.label;
    const type = field(t('rs.js.keyrows.f_type'), el('select'));
    for (const k of ['chord', 'seq', 'text', 'mod', 'action']) { const o = el('option', '', t('rs.js.keyrows.type_' + k)); o.value = k; type.append(o); }
    type.value = def.type;
    const value = field(t('rs.js.keyrows.f_value'), el('input')); value.value = def.value; value.maxLength = 200; value.spellcheck = false; value.autocapitalize = 'off'; value.autocomplete = 'off';
    // kind "Action": a select with readable names instead of the field for keys or text (never the internal words, fault 6)
    const choices = actionChoices(Object.keys(this.o.actions));
    const actW = el('div', 'field'), act = el('select', 'select'); act.id = 'kf' + Math.random().toString(36).slice(2, 8);
    const actLabel = el('label', '', t('rs.js.keyrows.f_action')); actLabel.htmlFor = act.id; actW.append(actLabel, act); form.append(actW);
    for (const c of choices) { const o = el('option', '', t(c.key)); o.value = c.value; act.append(o); }
    if (choices.some((c) => c.value === String(def.value).toLowerCase())) act.value = String(def.value).toLowerCase();
    act.addEventListener('change', () => { if (!label.value.trim() || label.dataset.auto === '1') { label.value = act.selectedOptions[0].textContent.slice(0, 24); label.dataset.auto = '1'; } });
    label.addEventListener('input', () => { label.dataset.auto = ''; });
    const hint = el('p', 'field-hint'); form.append(hint);
    const tplWrap = el('div', 'field'), tpl = el('select', 'select');
    tplWrap.append(el('label', '', t('rs.js.keyrows.f_template')), tpl); form.append(tplWrap);
    tpl.append(Object.assign(el('option', '', t('rs.js.keyrows.pick_template')), { value: '' }));
    for (const [os, title] of [['windows', 'Windows'], ['linux', 'Linux']]) {
      const g = el('optgroup'); g.label = title;
      for (const x of TEMPLATES[os]) { const o = el('option', '', t(x.nameKey)); o.value = x.value; g.append(o); }
      tpl.append(g);
    }
    tpl.addEventListener('change', () => { if (!tpl.value) return; value.value = tpl.value; if (!label.value.trim()) label.value = tpl.selectedOptions[0].textContent.slice(0, 16); tpl.value = ''; });
    const bind = el('label', 'check'), only = el('input'); only.type = 'checkbox'; only.checked = !!def.conn;
    bind.append(only, el('span', '', t('rs.js.keyrows.only_here'))); form.append(bind);
    const err = el('p', 'field-error'); err.setAttribute('role', 'alert'); form.append(err);
    const sync = () => {
      const isAct = type.value === 'action';
      hint.textContent = isAct ? '' : t('rs.js.keyrows.hint_' + type.value); hint.hidden = isAct;
      value.parentNode.hidden = isAct; actW.hidden = !isAct; tplWrap.hidden = type.value !== 'seq';
    };
    type.addEventListener('change', sync); sync();

    const row2 = el('div', 'cacts');
    const btn = (text, cls, fn) => { const b = el('button', 'btn ' + cls, text); b.type = 'button'; b.addEventListener('click', fn); row2.append(b); return b; };
    btn(t('rs.js.keyrows.save'), 'go', async () => {
      const v = validateKeyDef({ label: label.value, type: type.value, value: type.value === 'action' ? act.value : value.value, conn: only.checked ? this.o.connId : '' }, { actions: Object.keys(this.o.actions) });
      if (!v.ok) { err.textContent = v.error; return; }
      if (v.def.type === 'text' && looksLikeSecret(v.def.label, v.def.value) && !(await ask(t('rs.js.keyrows.secret_title'), t('rs.js.keyrows.secret_text'), t('rs.js.keyrows.save')))) return;
      if (def.scope && i >= 0) v.def.scope = def.scope;
      if (i >= 0) row.items[i] = v.def; else row.items.push(v.def);
      this.save(); d.close(); this.paint();
    });
    if (i >= 0) {
      const move = (by) => { const j = i + by; if (j < 0 || j >= row.items.length) return; const [m] = row.items.splice(i, 1); row.items.splice(j, 0, m); this.save(); d.close(); this.paint(); };
      btn('←', '', () => move(-1)).setAttribute('aria-label', t('rs.js.keyrows.left'));
      btn('→', '', () => move(1)).setAttribute('aria-label', t('rs.js.keyrows.right'));
      btn(t('rs.js.keyrows.delete'), 'dgo', () => { row.items.splice(i, 1); this.save(); d.close(); this.paint(); });
    }
    btn(t('rs.js.keyrows.cancel'), '', () => d.close());
    const sb = el('div', 'sheet-body'); sb.append(el('h2', 'sheet-title', i >= 0 ? t('rs.js.keyrows.edit_key') : t('rs.js.keyrows.new_key', { group: rowTitle(row) })), form, row2); d.append(sb);
    d.addEventListener('close', () => { this.editorOpen = false; d.remove(); });
    this.editorOpen = true; document.body.append(d); d.showModal(); label.focus();
  }
}

/** Keeps these rows the same on every device of the person: the local ones are already drawn, the server is asked in the background. Both session pages call it right after making their rows. */
export function syncKeys(rows, win = window) {
  const sync = createKeySync({
    request: (method, body, opts) => door(method, '/api/remote/key-rows', body, opts),
    storage: rows.storage, defaults: DEFAULT_ROWS, read: () => rows.rows, apply: (r) => rows.take(r),
    busy: () => rows.editorOpen,          // an open editor points into the rows: they are not swapped under it
  });
  rows.onChange = () => sync.changed();
  win.addEventListener('pagehide', () => sync.flush());
  sync.start();
  return sync;
}

export { charKeysym };
