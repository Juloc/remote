/* =====================================================================
 * The key rows of the picture (RDP, VNC): groups of keys under the picture (keys, combos, functions) and one bar that is always there. A key is a combination ("ctrl+c"), a shortcut (a row of
 * combinations), a text snippet, a hold key (Ctrl, Alt, Shift, Win: tap once = the next key or click, twice = held, again = off; keys-sticky.js) or an action of the page. In edit mode a tap opens
 * the editor (change, delete, move) and the "+" adds a key. Moved from JulOS (app.js, "Tasten"); written as DOM nodes (SEC-05).
 *
 * Where it is kept: in this browser (localStorage), per device. JulOS mirrored the rows to its server; here a phone and a desktop usually want different keys, and a text snippet is no place for a
 * secret in a vault (docs/DECISIONS.md, 6).
 * ===================================================================== */
import { t } from './i18n.js';
import { el } from './session-core.js';
import { StickyMods } from './keys-sticky.js';
import { charKeysym, parseChord, parseSequence, sequenceOps, heldAfter, textOps, chunk, TEMPLATES, validateKeyDef, keyApplies, looksLikeSecret } from './keys-shortcuts.js';

const STORE = 'rs.keyrows.v1';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const item = (label, type, value) => ({ label, type, value });
const act = (label, action) => item(label, 'action', action);

/** Key labels that are names on a keyboard, so they are the same in every language. */
export const DEFAULT_ROWS = [
  { id: 'keys', items: [
    item('Alt', 'mod', 'alt'), item('Shift', 'mod', 'shift'), item('Win', 'mod', 'super'),
    item('←', 'chord', 'left'), item('↑', 'chord', 'up'), item('↓', 'chord', 'down'), item('→', 'chord', 'right'),
    item('↵', 'chord', 'enter'), item('⌫', 'chord', 'backspace'), item('Del', 'chord', 'delete'),
    item('Home', 'chord', 'home'), item('End', 'chord', 'end'), item('PgUp', 'chord', 'pageup'), item('PgDn', 'chord', 'pagedown'), item('⇧Tab', 'chord', 'shift+tab')] },
  { id: 'combos', items: [
    item('Ctrl+C', 'chord', 'ctrl+c'), item('Ctrl+V', 'chord', 'ctrl+v'), item('Ctrl+X', 'chord', 'ctrl+x'), item('Ctrl+A', 'chord', 'ctrl+a'), item('Ctrl+Z', 'chord', 'ctrl+z'),
    item('Ctrl+F', 'chord', 'ctrl+f'), item('Alt+Tab', 'chord', 'alt+tab'), item('Alt+F4', 'chord', 'alt+f4'), item('Ctrl+Alt+Del', 'chord', 'ctrl+alt+delete')] },
  { id: 'funcs', items: [act('⌨', 'keyboard'), act('Paste text', 'pastetext'), act('Clipboard', 'clip'), act('Send file', 'sendfile'), act('Photo', 'photo')] },
  { id: 'bar', fixed: true, items: [item('Esc', 'chord', 'esc'), item('Ctrl', 'mod', 'ctrl'), item('Tab', 'chord', 'tab'), act('⌨', 'keyboard'), act('⛶', 'fullscreen')] },
];
const clone = (o) => JSON.parse(JSON.stringify(o));

/** A saved layout is only taken when its parts are the ones this script knows (the fixed bar and the three groups); anything else is the default. */
export function normalizeRows(saved) {
  if (!Array.isArray(saved) || !saved.some((r) => r && r.fixed) || !['keys', 'combos', 'funcs'].every((id) => saved.some((r) => r && r.id === id))) return null;
  const ok = (k) => k && typeof k.label === 'string' && typeof k.value === 'string' && ['chord', 'seq', 'text', 'mod', 'action'].includes(k.type);
  return saved.filter((r) => r && typeof r.id === 'string' && Array.isArray(r.items)).map((r) => ({ id: r.id, fixed: !!r.fixed, ...(typeof r.title === 'string' ? { title: r.title } : {}), items: r.items.filter(ok) }));
}
export function loadRows(storage = localStorage) {
  try { const r = normalizeRows(JSON.parse(storage.getItem(STORE))); if (r) return r; } catch { /* the default */ }
  return clone(DEFAULT_ROWS);
}
export function saveRows(rows, storage = localStorage) { try { storage.setItem(STORE, JSON.stringify(rows)); } catch { /* the rows stay for this page only */ } }

const GROUP_TITLE = { keys: 'rs.js.keyrows.g_keys', combos: 'rs.js.keyrows.g_combos', funcs: 'rs.js.keyrows.g_funcs', bar: 'rs.js.keyrows.g_bar' };
/** The default labels that are words are shown in the language of the page (a label the person typed stays as it is). */
const LABEL_KEYS = { 'Paste text': 'rs.js.keyrows.l_paste', Clipboard: 'rs.js.keyrows.l_clip', 'Send file': 'rs.js.keyrows.l_file', Photo: 'rs.js.keyrows.l_photo' };
const labelOf = (def) => (Object.hasOwn(LABEL_KEYS, def.label) ? t(LABEL_KEYS[def.label]) : def.label);
const rowTitle = (r) => (r.title !== undefined ? r.title : GROUP_TITLE[r.id] ? t(GROUP_TITLE[r.id]) : r.id);

/** A small dialog with a question; resolves true on yes. */
function ask(title, text, yes) {
  return new Promise((resolve) => {
    const d = el('dialog', 'rs-sheet'); let answer = false;
    const row = el('div', 'rs-actions');
    const ok = el('button', 'rs-btn primary', yes), no = el('button', 'rs-btn', t('rs.js.keyrows.cancel'));
    ok.type = no.type = 'button';
    ok.addEventListener('click', () => { answer = true; d.close(); }); no.addEventListener('click', () => d.close());
    row.append(ok, no); d.append(el('h2', '', title), el('p', '', text), row);
    d.addEventListener('close', () => { d.remove(); resolve(answer); });
    document.body.append(d); d.showModal();
  });
}

export class KeyRows {
  /**
   * @param {{kind: string, connId: string, down: (sym:number)=>void, up: (sym:number)=>void, actions: Record<string, ()=>void>, say: (text:string)=>void, storage?: Storage}} o
   * down/up press and release a key of the remote machine; actions are the named things the page can do ("keyboard", "pastetext", "clip", "fullscreen").
   */
  constructor(o) {
    this.o = o; this.storage = o.storage || localStorage;
    this.rows = loadRows(this.storage);
    this.root = el('div', 'rs-keyrows');
    this.sticky = new StickyMods({ down: (s) => this.alive() && o.down(s), up: (s) => this.alive() && o.up(s), changed: () => this.paint() });
    this.chain = Promise.resolve();
    this.open = 'keys'; this.editing = false; this.typing = null; this.live = true;
    this.paint();
  }

  alive() { return this.live; }
  destroy() { this.live = false; this.sticky.releaseAll(); }
  /** After a reconnect or when the session goes: nothing may stay held on the remote machine. */
  releaseMods(force = false) { this.sticky.releaseAll(force); }
  enqueue(fn) { this.chain = this.chain.then(fn).catch(() => {}); return this.chain; }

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
  save() { saveRows(this.rows, this.storage); }
  keyButton(def, r, i) {
    const b = el('button', 'rs-key', labelOf(def)); b.type = 'button';
    if (def.type === 'mod') { const s = this.sticky.get(def.value); if (s !== 'off') b.classList.add(s === 'lock' ? 'lock' : 'once'); b.setAttribute('aria-pressed', String(s !== 'off')); }
    if (this.editing) b.classList.add('edit');
    b.addEventListener('pointerdown', (e) => e.preventDefault());             // a tap on a key must not take the focus from the picture or the device keyboard
    b.addEventListener('click', () => (this.editing ? this.edit(r, i) : this.run(def)));
    return b;
  }
  paint() {
    const kind = this.o.kind, connId = this.o.connId;
    const view = (r) => r.items.map((def, i) => ({ def, i })).filter((x) => this.editing || keyApplies(x.def, { kind, connId }));
    const nodes = [];
    const heads = el('div', 'rs-keyheads');
    this.rows.forEach((r, ri) => {
      if (r.fixed) return;
      const h = el('button', 'rs-btn' + (this.open === r.id ? ' primary' : ''), rowTitle(r)); h.type = 'button'; h.setAttribute('aria-expanded', String(this.open === r.id));
      h.addEventListener('click', () => { this.open = this.open === r.id ? '' : r.id; this.paint(); });
      heads.append(h);
    });
    const edit = el('button', 'rs-btn' + (this.editing ? ' primary' : ''), this.editing ? t('rs.js.keyrows.done') : t('rs.js.keyrows.edit')); edit.type = 'button';
    edit.setAttribute('aria-pressed', String(this.editing));
    edit.addEventListener('click', () => { this.editing = !this.editing; this.paint(); });
    heads.append(edit);
    nodes.push(heads);
    this.rows.forEach((r, ri) => {
      if (!r.fixed && this.open !== r.id) return;
      const line = el('div', 'rs-keyline' + (r.fixed ? ' bar' : ''));
      line.setAttribute('role', 'group'); line.setAttribute('aria-label', rowTitle(r));
      for (const { def, i } of view(r)) line.append(this.keyButton(def, ri, i));
      if (this.editing) { const add = el('button', 'rs-key add', '+'); add.type = 'button'; add.setAttribute('aria-label', t('rs.js.keyrows.add')); add.addEventListener('click', () => this.edit(ri, -1)); line.append(add); }
      nodes.push(line);
    });
    if (this.editing) {
      const reset = el('button', 'rs-btn', t('rs.js.keyrows.reset')); reset.type = 'button';
      reset.addEventListener('click', async () => { if (await ask(t('rs.js.keyrows.reset'), t('rs.js.keyrows.reset_text'), t('rs.js.keyrows.reset'))) { this.rows = clone(DEFAULT_ROWS); try { this.storage.removeItem(STORE); } catch { /* none */ } this.paint(); } });
      nodes.push(reset);
    }
    this.root.replaceChildren(...nodes);
  }

  /* ---------- the editor of one key ---------- */
  edit(ri, i) {
    const row = this.rows[ri], def = i >= 0 ? row.items[i] : { label: '', type: 'chord', value: '' };
    const d = el('dialog', 'rs-sheet'), form = el('div', 'rs-form');
    const field = (label, node) => { const w = el('label', 'rs-field'); w.append(el('span', '', label), node); form.append(w); return node; };
    const label = field(t('rs.js.keyrows.f_label'), el('input')); label.maxLength = 24; label.value = def.label;
    const type = field(t('rs.js.keyrows.f_type'), el('select'));
    for (const k of ['chord', 'seq', 'text', 'mod', 'action']) { const o = el('option', '', t('rs.js.keyrows.type_' + k)); o.value = k; type.append(o); }
    type.value = def.type;
    const value = field(t('rs.js.keyrows.f_value'), el('input')); value.value = def.value; value.maxLength = 200; value.spellcheck = false; value.autocapitalize = 'off'; value.autocomplete = 'off';
    const hint = el('p', 'rs-hint'); form.append(hint);
    const tplWrap = el('label', 'rs-field'), tpl = el('select');
    tplWrap.append(el('span', '', t('rs.js.keyrows.f_template')), tpl); form.append(tplWrap);
    tpl.append(Object.assign(el('option', '', t('rs.js.keyrows.pick_template')), { value: '' }));
    for (const [os, title] of [['windows', 'Windows'], ['linux', 'Linux']]) {
      const g = el('optgroup'); g.label = title;
      for (const x of TEMPLATES[os]) { const o = el('option', '', t(x.nameKey)); o.value = x.value; g.append(o); }
      tpl.append(g);
    }
    tpl.addEventListener('change', () => { if (!tpl.value) return; value.value = tpl.value; if (!label.value.trim()) label.value = tpl.selectedOptions[0].textContent.slice(0, 16); tpl.value = ''; });
    const bind = el('label', 'rs-check'), only = el('input'); only.type = 'checkbox'; only.checked = !!def.conn;
    bind.append(only, el('span', '', t('rs.js.keyrows.only_here'))); form.append(bind);
    const err = el('p', 'rs-err'); err.setAttribute('role', 'alert'); form.append(err);
    const sync = () => { hint.textContent = t('rs.js.keyrows.hint_' + type.value, { actions: Object.keys(this.o.actions).join(', ') }); tplWrap.hidden = type.value !== 'seq'; };
    type.addEventListener('change', sync); sync();

    const row2 = el('div', 'rs-actions');
    const btn = (text, cls, fn) => { const b = el('button', 'rs-btn ' + cls, text); b.type = 'button'; b.addEventListener('click', fn); row2.append(b); return b; };
    btn(t('rs.js.keyrows.save'), 'primary', async () => {
      const v = validateKeyDef({ label: label.value, type: type.value, value: value.value, conn: only.checked ? this.o.connId : '' }, { actions: Object.keys(this.o.actions) });
      if (!v.ok) { err.textContent = v.error; return; }
      if (v.def.type === 'text' && looksLikeSecret(v.def.label, v.def.value) && !(await ask(t('rs.js.keyrows.secret_title'), t('rs.js.keyrows.secret_text'), t('rs.js.keyrows.save')))) return;
      if (i >= 0) row.items[i] = v.def; else row.items.push(v.def);
      this.save(); d.close(); this.paint();
    });
    if (i >= 0) {
      const move = (by) => { const j = i + by; if (j < 0 || j >= row.items.length) return; const [m] = row.items.splice(i, 1); row.items.splice(j, 0, m); this.save(); d.close(); this.paint(); };
      btn('←', '', () => move(-1)).setAttribute('aria-label', t('rs.js.keyrows.left'));
      btn('→', '', () => move(1)).setAttribute('aria-label', t('rs.js.keyrows.right'));
      btn(t('rs.js.keyrows.delete'), 'danger', () => { row.items.splice(i, 1); this.save(); d.close(); this.paint(); });
    }
    btn(t('rs.js.keyrows.cancel'), '', () => d.close());
    d.append(el('h2', '', i >= 0 ? t('rs.js.keyrows.edit_key') : t('rs.js.keyrows.new_key', { group: rowTitle(row) })), form, row2);
    d.addEventListener('close', () => d.remove());
    document.body.append(d); d.showModal(); label.focus();
  }
}

export { charKeysym };
