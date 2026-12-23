/* "Anzeigen": everything of one entry (user, password, 2FA code, web addresses, custom and hidden fields, notes), in the place of the list, with a way back. Every text is set with textContent (SEC-05). */
import { vt } from './vault-i18n.js';
import { el, icon, iconButton } from './vault-icons.js';

export function detailView(ctx) {
  const { s, state } = ctx;
  const item = state.item;
  const out = [];
  const head = el('div', 'vt-head');
  const back = iconButton('left', vt('back'), () => ctx.toList('show:' + item.id)); back.dataset.f = 'back';
  const tile = el('span', 'vt-tile'); tile.append(icon(item.type === 'note' ? 'note' : 'key'));
  head.append(back, tile, el('h3', 'vt-headname', item.name));
  const editable = s.canEdit(item);
  const edit = iconButton('edit', editable ? vt('edit') : vt('edit_na'), () => (editable ? ctx.editor.start(item, 'detail') : ctx.flash(vt('edit_na'))));
  edit.dataset.f = 'edit';
  if (!editable) { edit.setAttribute('aria-disabled', 'true'); edit.classList.add('off'); }
  head.append(edit);
  out.push(head);

  const box = el('div', 'vt-fields');
  const login = item.login;
  const field = (label, value, { mono = true, secret = false, buttons = [], id = '' } = {}) => {
    const f = el('div', 'vt-field-row');
    const body = el('div', 'vt-field-body');
    const shown = !secret || state.shown.has(id);
    const val = el('div', 'vt-field-value' + (mono ? ' mono' : ''), shown ? value : '••••••••••••');
    body.append(el('div', 'vt-field-label', label), val);
    f.append(body);
    if (secret) {
      const eye = iconButton(shown ? 'eye-off' : 'eye', shown ? vt('hide') : vt('show'), () => { if (shown) state.shown.delete(id); else state.shown.add(id); ctx.rerender(); });
      eye.dataset.f = 'eye:' + id;
      f.append(eye);
    }
    for (const b of buttons) f.append(b);
    box.append(f);
    return val;
  };
  const button = (key, name, label, fn) => { const b = iconButton(name, label, fn); b.dataset.f = key; return b; };
  if (login) {
    if (login.username) field(vt('f_user'), login.username, { buttons: [button('tu', 'keyboard', vt('insert_user'), () => ctx.act.typeUser(item)), button('cu', 'copy', vt('copy_user'), () => ctx.act.copyField(login.username, 'no_user'))] });
    if (login.password) field(vt('f_password'), login.password, { secret: true, id: 'pw', buttons: [button('tp', 'keyboard', vt('insert_password'), () => ctx.act.typePassword(item)), button('cp', 'copy', vt('copy_password'), () => ctx.act.copyField(login.password, 'no_password'))] });
    if (login.totp) {
      const val = field(vt('f_totp'), '', { buttons: [button('cc', 'copy', vt('copy_totp'), () => ctx.act.copyTotp(item))] });
      ctx.codes.show(item, box, (value, seconds, error) => { val.textContent = error || value + ' · ' + vt('seconds', { s: seconds }); });
    }
    for (const u of login.uris) field(vt('f_address'), u.uri);
  }
  item.fields.forEach((f, idx) => {
    if (f.type === 3) return;
    field(f.name || '', f.type === 2 ? String(f.value === 'true') : f.value ?? '', { secret: f.type === 1, id: 'cf' + idx, buttons: [button('cf' + idx, 'copy', vt('copy'), () => ctx.act.copyField(f.value, 'no_value'))] });
  });
  if (item.notes) field(vt('f_notes_label'), item.notes, { mono: false, buttons: [button('cn', 'copy', vt('copy'), () => ctx.act.copyField(item.notes, 'no_value'))] });
  out.push(box);
  return out;
}
