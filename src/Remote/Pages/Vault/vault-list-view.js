/* The open vault: the search, the entries that fit this connection (the first one unfolded), below them all others, folded. One entry is unfolded at a time; its actions are buttons in place, and "Mehr" adds the
 * rest (copy user and code, show, edit, remember) under them. Every text is set with textContent (SEC-05). */
import { vt } from './vault-i18n.js';
import { el, icon, iconButton } from './vault-icons.js';
import { sections, unfoldedId, pressed } from './vault-ui-logic.js';

export const MAX_ROWS = 300;

/** An action of an unfolded entry: a pill with a word (and an icon), named for the focus by `key`. */
function action(key, label, fn, { iconName = '', primary = false, cls = '' } = {}) {
  const b = el('button', 'vt-act' + (primary ? ' vt-primary' : '') + (cls ? ' ' + cls : '')); b.type = 'button'; b.dataset.f = key;
  if (iconName) b.append(icon(iconName));
  if (label) b.append(el('span', '', label));
  b.addEventListener('click', fn);
  return b;
}

export function listView(ctx) {
  const { s, state, config } = ctx;
  const search = el('div', 'vt-search'); search.append(icon('search'));
  const input = el('input'); input.name = 'q'; input.type = 'search'; input.value = state.query; input.placeholder = vt('search'); input.setAttribute('aria-label', vt('search')); input.autocomplete = 'off'; input.spellcheck = false;
  input.addEventListener('input', () => { state.query = input.value; refresh(); });
  search.append(input);
  const rows = el('div', 'vt-rows');
  const out = [search];
  if (s.lastError && s.lastError.code !== 'vault.session_expired') out.push(el('p', 'vt-hint', vt('old_data')));
  out.push(rows);

  function refresh() {
    ctx.codes.forget(rows);
    const { fitting, rest, total } = sections(s.items, ctx.matches(), state.query);
    const open = unfoldedId(state.unfolded, fitting);
    const nodes = [];
    if (fitting.length) nodes.push(el('h3', 'vt-label', vt('fits', { name: config.name })), ...fitting.map((e) => entry(e, open)));
    else if (!state.query.trim() && total) nodes.push(el('p', 'vt-empty', vt('matches_none', { name: config.name })));
    const shown = rest.slice(0, Math.max(0, MAX_ROWS - fitting.length));
    if (shown.length) nodes.push(el('h3', 'vt-label', vt('all_entries')), ...shown.map((e) => entry(e, open)));
    if (!fitting.length && !rest.length) nodes.push(el('p', 'vt-empty', total ? vt('empty_search') : vt('empty')));
    if (shown.length < rest.length) nodes.push(el('p', 'vt-empty', vt('too_many')));
    rows.replaceChildren(...nodes);
  }

  function entry({ item, hit }, open) {
    const unfolded = item.id === open;
    const card = el('div', 'vt-entry' + (unfolded ? ' open' : ''));
    const head = el('button', 'vt-entry-head'); head.type = 'button'; head.dataset.f = 'h:' + item.id;
    head.setAttribute('aria-expanded', String(unfolded));
    const tile = el('span', 'vt-tile'); tile.append(icon(item.type === 'note' ? 'note' : 'key'));
    const text = el('span', 'vt-entry-text');
    const line = [item.type === 'note' ? vt('note') : item.login?.username, hit?.remembered ? vt('remembered') : ''].filter(Boolean).join(' · ');
    text.append(el('span', 'vt-name', item.name), el('span', 'vt-user', line));
    head.append(tile, text, icon(unfolded ? 'up' : 'chevron-down'));
    head.addEventListener('click', () => { state.unfolded = pressed(open, item.id); state.more = null; ctx.rerender(); });
    card.append(head);
    if (unfolded) card.append(...actions(item));
    return card;
  }

  function actions(item) {
    const login = item.type === 'login' ? item.login : null;
    const bar = el('div', 'vt-acts');
    if (login?.password) bar.append(action('pw:' + item.id, vt('insert_password'), () => ctx.act.typePassword(item), { iconName: 'key', primary: true }));
    if (login?.username) {
      const user = action('u:' + item.id, vt('f_user'), () => ctx.act.typeUser(item)); user.title = vt('insert_user'); user.setAttribute('aria-label', vt('insert_user'));
      bar.append(user);
    }
    if (login?.totp) {
      const code = action('c:' + item.id, '', () => ctx.act.typeCode(item), { iconName: 'clock', cls: 'vt-code' });
      const label = el('span', 'vt-code-text'), left = el('span', 'vt-code-left');
      code.append(label, left);
      code.title = vt('f_totp');
      ctx.codes.show(item, rows, (value, seconds, error) => {
        label.textContent = value;
        left.textContent = error || vt('seconds', { s: seconds });
        const name = error || vt('insert_code', { code: value });
        if (code.getAttribute('aria-label') !== name) code.setAttribute('aria-label', name);
      });
      bar.append(code);
    }
    if (login?.password) {
      const copy = iconButton('copy', vt('copy_password'), () => ctx.act.copyField(login.password, 'no_password'), 'vt-act-icon');
      copy.dataset.f = 'cp:' + item.id;
      bar.append(copy);
    }
    if (!login) bar.append(action('show:' + item.id, vt('view'), () => ctx.showDetail(item), { iconName: 'eye' }));
    const moreOpen = state.more === item.id;
    const more = action('m:' + item.id, vt('more'), () => { state.more = moreOpen ? null : item.id; ctx.rerender(); }, { iconName: 'more' });
    more.setAttribute('aria-expanded', String(moreOpen));
    bar.append(more);
    return moreOpen ? [bar, moreActions(item, login)] : [bar];
  }

  function moreActions(item, login) {
    const box = el('div', 'vt-acts vt-more');
    if (login?.username) box.append(action('cu:' + item.id, vt('copy_user'), () => ctx.act.copyField(login.username, 'no_user'), { iconName: 'user' }));
    if (login?.totp) box.append(action('cc:' + item.id, vt('copy_totp'), () => ctx.act.copyTotp(item), { iconName: 'copy' }));
    if (login) box.append(action('show:' + item.id, vt('view'), () => ctx.showDetail(item), { iconName: 'eye' }));
    const editable = s.canEdit(item);
    const edit = action('ed:' + item.id, vt('edit'), () => (editable ? ctx.editor.start(item, 'list') : ctx.flash(vt('edit_na'))), { iconName: 'edit', cls: editable ? '' : 'off' });
    if (!editable) { edit.setAttribute('aria-disabled', 'true'); edit.title = vt('edit_na'); }
    box.append(edit);
    if (login) {
      const on = state.remembered === item.id;
      const keep = action('rm:' + item.id, vt('remember', { name: config.name }), async () => {
        keep.disabled = true;
        const ok = await ctx.remember(on ? null : item.id);
        keep.disabled = false;
        if (ok) { state.remembered = on ? '' : item.id; ctx.rerender(); }
      }, { iconName: on ? 'check' : '' });
      keep.setAttribute('aria-pressed', String(on));
      box.append(keep);
    }
    return box;
  }

  refresh();
  return out;
}
