/* =====================================================================
 * Draws one part of the sheet of a phone from the one list of what a session can do (session-actions.js): the order, the signs and the texts are those of the list, what an entry does is what the page says
 * (the provider of phone-bars.js). An action closes the sheet (done), a switch or a choice leaves it open. Built from the kit's classes (.sw, .mini, .btn); every name is set as text (SEC-05).
 * ===================================================================== */
import { el } from './session-core.js';
import { sign } from './session-signs.js';
import { CHOICES, HOLD_KEYS, F_KEYS, KEY_GRID, labelOf, linkNumbers } from './session-actions.js';
import { fmtNumber } from './i18n.js';

const TERMINAL_GRID = [['esc', 'esc', 'Esc'], ['tab', 'tab', 'Tab'], ['stab', 'shift+tab', 'rs.js.keyrows.l_shift_tab'], ['cc', 'ctrl+c', 'rs.js.keyrows.l_ctrl_c'], ['cd', 'ctrl+d', 'rs.js.keyrows.l_ctrl_d'], ['cz', 'ctrl+z', 'rs.js.keyrows.l_ctrl_z'], ['cl', 'ctrl+l', 'rs.js.keyrows.l_ctrl_l'], ['cr', 'ctrl+r', 'rs.js.keyrows.l_ctrl_r']];

/** A button that leaves the focus (and so the soft keyboard) where it is. */
export function button(cls, run, ...children) {
  const b = el('button', cls); b.type = 'button'; b.append(...children.filter((c) => c !== null && c !== undefined && c !== false));
  b.addEventListener('pointerdown', (e) => e.preventDefault());
  if (run) b.addEventListener('click', run);
  return b;
}

export function switchEl(on, label) {
  const s = el('span', 'sw'); s.setAttribute('aria-hidden', 'true'); s.classList.toggle('on', !!on);
  return s;
}

/** A row: sign, words, what stands at the right. */
export function row(name, text, run, { value = null, on = null, more = false, danger = false, off = false } = {}) {
  const words = el('span', 'mt', text);
  const b = button('mr' + (danger ? ' danger' : ''), run, name ? sign(name) : null, words,
    value !== null ? el('small', '', value) : null, on !== null ? switchEl(on) : null, more ? sign('right', 's') : null);
  if (on !== null) { b.setAttribute('role', 'switch'); b.setAttribute('aria-checked', String(!!on)); }
  b.disabled = !!off;
  return b;
}

/** A choice of a few: the kit's segmented control with its sliding thumb. */
export function seg(options, current, pick, label) {
  const box = el('div', 'mini'); box.setAttribute('role', 'group'); box.setAttribute('aria-label', label);
  for (const [v, text] of options) { const b = button('', () => pick(v), document.createTextNode(text)); b.setAttribute('aria-pressed', String(v === current)); box.append(b); }
  box.append(el('span', 'thumb'));
  return box;
}

const lab = (text, node) => { const d = el('div', 'ml'); d.append(el('span', '', text), node); return d; };
const chips = (options, current, pick) => {
  const d = el('div', 'mch');
  for (const [v, text, off] of options) { const b = button(v === current ? 'on' : '', () => pick(v), document.createTextNode(text)); b.setAttribute('aria-pressed', String(v === current)); b.disabled = !!off; d.append(b); }
  return d;
};
const zoomRow = (value, step, unit, off, labels) => {
  const d = el('div', 'mz'), minus = button('mb', () => step(-1), sign('minus')), plus = button('mb', () => step(1), sign('plus'));
  minus.setAttribute('aria-label', labels[0]); plus.setAttribute('aria-label', labels[1]);
  minus.disabled = plus.disabled = !!off;
  d.append(minus, el('b', '', off ? '–' : value + unit), plus);
  return d;
};
const slider = (value, min, max, step, run, label, fmt) => {
  const d = el('div', 'msl'), i = el('input'), out = el('b', '', fmt(value));
  i.type = 'range'; i.min = min; i.max = max; i.step = step; i.value = value; i.setAttribute('aria-label', label);
  i.addEventListener('input', () => { const v = Number(i.value); out.textContent = fmt(v); run(v); });
  d.append(i, out);
  return d;
};

/**
 * @param {{t: Function, terminal: boolean, entries: object[], p: object, done: () => void, again: () => void, page: (title: string, build: () => Node[]) => void}} c
 * p: what the page can do: on(id), value(id), choices(id), set(id, v), run(id), page(id), numbers(), fixed(), keyGrid(), hold(mod), tapHold(mod), own(), texts().
 */
export function drawMenu(c) {
  const t = c.t, p = c.p, out = [];
  const set = (id, v) => { p.set(id, v); c.again(); };
  const names = (id) => (p.choices(id) || (CHOICES[id] || []).map(([v, key]) => [v, t(key)]));
  const text = (e) => (String(e.text || '').startsWith('term.') ? t(e.text) : labelOf(e.text || '', t));
  const action = (e) => () => { if (e.more) { c.page(text(e), () => p.page(e.id, c)); return; } c.done(); p.run(e.id); };
  for (const e of c.entries) {
    switch (e.type) {
      case 'line': out.push(el('hr')); break;
      case 'head': out.push(el('div', 'mc', text(e))); break;
      case 'numbers': {
        const box = el('div', 'mnum');
        const [ms, fps, kbps, level] = p.numbers();
        const parts = linkNumbers({ ms, fps, kbps }, { terminal: c.terminal, t, num: (n, d) => n.toLocaleString(undefined, { maximumFractionDigits: d }) }).split(' · ').filter(Boolean);
        if (!parts.length) { const s = el('span'); s.append(el('b', '', '\u00a0')); box.append(s); }          // the row keeps its height until the first number comes
        for (const x of parts) { const [n, ...unit] = x.split(' '); const s = el('span', level === 'ok' ? '' : 'slow'); s.append(el('b', '', n), document.createTextNode(unit.join(' '))); box.append(s); }
        box.dataset.live = 'numbers';
        out.push(box); break;
      }
      case 'row': {
        const v = p.value(e.id);
        out.push(row(e.sign, e.id === 'disconnect' && c.terminal ? text(e) : text(e), action(e), { more: e.more, danger: e.danger, value: typeof v === 'string' && v ? v : null }));
        break;
      }
      case 'switch': out.push(row(e.id === 'sound' && !p.on(e.id) ? 'voloff' : e.id === 'mic' && !p.on(e.id) ? 'micoff' : e.sign, text(e), () => { p.set(e.id, !p.on(e.id)); c.again(); }, { on: p.on(e.id) })); break;
      case 'seg': {
        out.push(lab(text(e), seg(names(e.id), p.value(e.id), (v) => set(e.id, v), text(e))));
        if (e.id === 'finger') { const speed = p.value('speed'); if (speed !== undefined) out.push(lab(t('rs.js.ph.speed'), slider(speed, 0.6, 3, 0.1, (v) => p.set('speed', v), t('rs.js.ph.speed'), (v) => fmtNumber(v, 1)))); }
        break;
      }
      case 'chips': out.push(chips(p.choices(e.id), p.value(e.id), (v) => set(e.id, v))); break;
      case 'zoom': out.push(zoomRow(p.value('zoom'), (d) => set('zoomStep', d), ' %', p.fixed(), [t('rs.js.zoom_out'), t('rs.js.zoom_in')])); break;
      case 'font': out.push(zoomRow(p.value('font'), (d) => set('fontStep', d), ' px', false, [t('rs.js.font_smaller'), t('rs.js.font_larger')])); break;
      case 'search': out.push(row(e.sign, text(e), action(e))); break;
      case 'slider': out.push(slider(p.value(e.id), 0, 100, 25, (v) => p.set(e.id, v), text(e), (v) => v + ' %')); break;
      case 'level': break;
      case 'keys': {
        const list = c.terminal && e.id === 'grid' ? TERMINAL_GRID : c.terminal && e.id === 'fkeys' ? F_KEYS : e.id === 'grid' ? KEY_GRID : F_KEYS;
        const box = el('div', 'mkg' + (e.id === 'fkeys' ? ' six' : ''));
        for (const [, chordText, label] of list) box.append(button('', () => { const held = HOLD_KEYS.some(([m]) => p.hold(m) === 'once'); p.press(chordText); if (held) c.again(); },          /* the sheet stays: the next key is one press away, and the picture is above it */
          chordText === 'win' ? sign('win') : null, document.createTextNode(labelOf(label, t))));
        out.push(box); break;
      }
      case 'hold': {
        const box = el('div', 'mkg');
        for (const [mod, label] of HOLD_KEYS) {
          const state = p.hold(mod), b = button(state === 'off' ? '' : state === 'lock' ? 'on fix' : 'on', () => { p.tapHold(mod); c.again(); }, document.createTextNode(labelOf(label, t)), state === 'off' ? null : el('small', '', t(state === 'lock' ? 'rs.js.hold_locked' : 'rs.js.hold_once')));
          b.setAttribute('aria-pressed', String(state !== 'off')); box.append(b);
        }
        out.push(box); break;
      }
      case 'own': out.push(...p.own(c)); break;
      case 'note': out.push(el('div', 'mout', text(e))); break;
      case 'files': case 'clips': case 'transfers': { const box = el('div', 'mdock'); box.dataset.dock = e.id; out.push(box); break; }
      default: break;
    }
  }
  return out;
}
