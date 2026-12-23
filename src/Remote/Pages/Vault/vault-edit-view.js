/* Editing an entry (step 5, decision 13): one form in the place of the list; what is saved and how is vault-edit.js and VaultSession.saveEdit. Every text is set with textContent (SEC-05). */
import { vt, vtError } from './vault-i18n.js';
import { el, icon, iconButton, link, find } from './vault-icons.js';
import { noSave } from './vault-fields.js';
import { validateEdit, isDirty, FIELD_TEXT, FIELD_HIDDEN } from './vault-edit.js';

export function createEditor(ctx) {
  const { s, state } = ctx;
  const rerender = () => ctx.rerender();
  const focusName = (name) => find(ctx.pop(), (n) => n.name === name)?.focus();
  const dirty = () => !!state.edit && isDirty(state.edit.handle.model, state.edit.model);

  /** Opens the form for an item; `from` is where "Abbrechen" and "Speichern" go back to ('list' or 'detail'). */
  async function start(item, from) {
    if (!ctx.act.guard()) return;
    let handle;
    try { handle = await s.beginEdit(item.id); } catch (e) { return ctx.flash(vtError(e), 'danger'); }
    state.item = item; state.from = from;
    state.edit = { handle, model: structuredClone(handle.model), errors: {}, error: '', conflict: false, busy: false, shown: new Set() };
    state.view = 'edit';
    ctx.render(true);
  }

  /** Back to where the form came from, with the entry as it is now (after a save, a cancel, a reload). */
  function leave(item) {
    state.edit = null;
    if (state.from === 'detail' && item) return ctx.showDetail(item);
    ctx.toList('ed:' + state.item.id);
  }
  function cancel() { const item = state.item; return leave(s.items.find((i) => i.id === item.id) ?? item); }

  async function save() {
    const ed = state.edit;
    if (!ed || ed.busy) return;
    if (!ctx.act.guard()) return;
    const v = validateEdit(ed.model);
    ed.errors = v.errors; ed.error = ''; ed.conflict = false;
    if (!v.ok) { rerender(); find(ctx.pop(), (n) => n.getAttribute?.('aria-invalid') === 'true')?.focus(); return; }
    ed.busy = true; rerender();
    try {
      const saved = await s.saveEdit(ed.handle, ed.model);
      if (state.edit !== ed) return;                                              // locked or left meanwhile
      await leave(saved ?? s.items.find((i) => i.id === ed.handle.id));
      ctx.flash(vt('saved'));
    } catch (e) {
      if (state.edit !== ed) return;
      ed.busy = false; ed.error = vtError(e); ed.conflict = e?.code === 'vault.edit_conflict';
      rerender();
    }
  }

  /** "Neu laden" after a conflict: take the server's state and show the entry as it is now; the changes of the form are dropped. */
  async function reload() {
    const ed = state.edit;
    if (!ed || ed.busy) return;
    ed.busy = true; rerender();
    try {
      await s.sync();
      await leave(s.items.find((i) => i.id === ed.handle.id));
    } catch (e) { if (state.edit === ed) { ed.busy = false; ed.error = vtError(e); ed.conflict = false; rerender(); } }
  }

  function view() {
    const ed = state.edit;
    const m = ed.model;
    const isLogin = state.item.type === 'login';
    const out = [];
    const head = el('div', 'vt-head');
    const tile = el('span', 'vt-tile'); tile.append(icon(isLogin ? 'key' : 'note'));
    head.append(tile, el('h3', 'vt-headname', vt('e_title')));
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
      g.append(addLink(vt('e_uri_add'), () => { m.uris.push({ src: null, uri: '', match: null }); rerender(); focusName(`uri${m.uris.length - 1}`); }));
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
    const addField = (type) => { m.fields.push({ src: null, name: '', value: '', type }); rerender(); focusName(`cfn${m.fields.length - 1}`); };
    g.append(addLink(vt('e_field_add_text'), () => addField(FIELD_TEXT)), addLink(vt('e_field_add_hidden'), () => addField(FIELD_HIDDEN)));
    body.append(g);

    const foot = el('div', 'vt-edit-foot');
    const err = el('p', 'vt-err', ed.error); err.setAttribute('role', 'alert');
    foot.append(err);
    if (ed.conflict) { const r = el('button', 'vt-btn', vt('e_reload')); r.type = 'button'; r.disabled = ed.busy; r.addEventListener('click', reload); foot.append(r); }
    const back = el('button', 'vt-btn', vt('e_cancel')); back.type = 'button'; back.dataset.f = 'cancel'; back.disabled = ed.busy; back.addEventListener('click', cancel);
    const submit = el('button', 'vt-btn vt-primary', ed.busy ? vt('e_saving') : vt('e_save')); submit.type = 'submit'; submit.disabled = ed.busy || ed.conflict;
    foot.append(back, submit);
    form.addEventListener('submit', (e) => { e.preventDefault(); save(); });
    form.append(body, foot);
    out.push(form);
    return out;
  }

  return { view, start, dirty, cancel };
}
