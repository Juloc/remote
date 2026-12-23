/* =====================================================================
 * One menu of the PC bar, drawn from the shared list (session-actions.js). What an entry does and shows comes from the handlers of the page: h[id] = { can?(), ... by type }:
 *   row      run()  |  page() -> nodes (a page inside the menu)          switch  on(), toggle()
 *   seg      value(), set(v), items? [[value, label]]                     chips   items() [[v, label]], value(), set(v), off?()
 *   zoom     percent(), step(dir), off?()                                 slider  value(), set(v), label
 *   numbers  sample() -> { ms, fps, kbps, level }                         keys    items? [[id, chord, label]], press(chord)
 *   hold     items? [[mod, label]], state(mod) -> 'off'|'once'|'lock', press(mod)
 *   own      list() [{ id, label }], press(id), remove(id), order(ids)    level   value() 0..1
 *   font     size(), step(dir)          transfers list() [{ text, share, cancel }]
 * Texts only as textContent (SEC-05).
 * ===================================================================== */
import { el } from './session-core.js';
import { sign } from './session-signs.js';
import { entriesOf, CHOICES, KEY_GRID, F_KEYS, HOLD_KEYS, labelOf } from './session-actions.js';

const noFocus = (b) => b.addEventListener('pointerdown', (e) => e.preventDefault());
export function button(cls, label, run) {
  const b = el('button', cls); b.type = 'button'; if (label) b.append(label); noFocus(b);
  if (run) b.addEventListener('click', run);
  return b;
}
export const iconButton = (name, title, run, cls = '') => { const b = button('xib ' + cls, '', run); b.title = title; b.setAttribute('aria-label', title); b.append(sign(name)); return b; };
const span = (cls, text) => el('span', cls, text);

/** The row of a menu: sign, words, what stands at the right. */
export function row(name, text, run, { value, on, sw, more, danger, off } = {}) {
  const b = button('mr' + (danger ? ' danger' : ''), '', run);
  b.setAttribute('role', sw ? 'menuitemcheckbox' : 'menuitem');
  if (name) b.append(sign(name));
  b.append(span('cut grow', text));
  if (value) b.append(el('small', '', value));
  if (sw) { b.setAttribute('aria-checked', String(!!on)); b.append(span('xtg' + (on ? ' on' : ''))); }
  if (more) b.append(sign('right', 's'));
  b.disabled = !!off;
  return b;
}

/** A segmented choice: a sunk track and one raised key. */
export function seg(items, value, set, label) {
  const box = el('div', 'xseg'); box.setAttribute('role', 'group'); box.setAttribute('aria-label', label);
  for (const [v, text] of items) {
    const b = button('', text, () => { for (const x of box.children) x.setAttribute('aria-pressed', String(x === b)); set(v); });
    b.setAttribute('aria-pressed', String(v === value)); box.append(b);
  }
  return box;
}

/**
 * @param {object} o  { menu, kind, h, t, num(n, d), close() (the menu goes, the keys go back) }
 * @returns {{ node, refresh() (redraw), tick() (the live numbers, once a second) }}
 */
export function createMenu(o) {
  const { menu, kind, h, t } = o;
  const node = el('div', 'xmn m-' + menu); node.setAttribute('role', 'menu');
  let page = null, live = [];
  const can = (id) => !!h[id] && h[id].can?.() !== false;

  function draw() {
    live = [];
    if (page) {
      const head = el('div', 'mp'); head.append(iconButton('left', t('rs.js.sm.back'), () => { page = null; draw(); }), el('b', '', page.title));
      node.replaceChildren(head, el('div', 'mp-body'));
      const body = node.lastChild;
      Promise.resolve(page.fill(ctx)).then((nodes) => body.replaceChildren(...[nodes].flat().filter(Boolean)));
      return;
    }
    node.replaceChildren(...entriesOf(menu, { kind, can }).flatMap((e) => [draw1(e)].flat()).filter(Boolean));
  }
  const ctx = {
    again: () => draw(), done: () => o.close(),
    page: (title, fill) => { page = { title, fill }; draw(); },
  };
  const after = (p) => Promise.resolve(p).then(draw);

  function draw1(e) {
    const x = h[e.id] || {}, text = e.text ? t(e.text) : '';
    switch (e.type) {
      case 'line': return el('hr');
      case 'head': return el('div', 'mc', text);
      case 'row': return row(x.sign || e.sign, x.text || text, () => { if (x.page) ctx.page(text, x.page); else { if (!x.keep) o.close(); x.run(ctx); } }, { more: e.more, danger: e.danger, value: x.value?.(), off: x.off?.() });
      case 'switch': return row(x.sign?.() || e.sign, x.text || text, () => after(x.toggle()), { sw: true, on: x.on() });
      case 'note': { const n = el('div', 'mout'); n.append(sign(e.sign, 's'), span('', text)); return n; }
      case 'seg': {
        const items = x.items || CHOICES[e.id].map(([v, k]) => [v, labelOf(k, t)]);
        const s = seg(items, x.value(), (v) => after(x.set(v)), text);
        if (e.id === 'numbersMode') return s;
        const box = el('div', 'ml'); box.append(span('', text), s); return box;
      }
      case 'chips': {
        const box = el('div', 'mch');
        for (const [v, label] of x.items()) { const b = button(v === x.value() ? 'on' : '', label, () => after(x.set(v))); b.disabled = !!x.off?.(); box.append(b); }
        return box;
      }
      case 'zoom': {
        const box = el('div', 'mz'); box.setAttribute('aria-label', text);
        const down = iconButton('minus', t('rs.js.zoom_out'), () => after(x.step('out'))), up = iconButton('plus', t('rs.js.zoom_in'), () => after(x.step('in')));
        down.disabled = up.disabled = !!x.off?.();
        box.append(down, el('b', '', x.off?.() ? '–' : x.percent() + ' %'), up);
        return box;
      }
      case 'font': {
        const box = el('div', 'mz'); box.setAttribute('aria-label', text);
        box.append(iconButton('minus', t('rs.js.font_smaller'), () => after(x.step(-1))), el('b', '', x.size() + ' px'), iconButton('plus', t('rs.js.font_larger'), () => after(x.step(1))));
        return box;
      }
      case 'search': return row('search', text, () => { o.close(); x.run(); });
      case 'slider': {
        const box = el('div', 'msl'), input = el('input', 'xrg'), out = el('b', '', x.value() + ' %');
        input.type = 'range'; input.min = 0; input.max = 100; input.step = x.step || 1; input.value = x.value(); input.setAttribute('aria-label', text);
        const paint = () => { input.style.setProperty('--p', input.value + '%'); out.textContent = input.value + ' %'; };
        input.addEventListener('input', () => { paint(); x.set(+input.value); }); paint();
        box.append(input, out); return box;
      }
      case 'level': {
        const box = el('div', 'mlev'), bar = el('i'); box.append(bar);
        live.push(() => bar.style.setProperty('--v', String(Math.round(Math.min(1, Math.max(0, x.value() * 2)) * 100) / 100)));
        live[live.length - 1]();
        return box;
      }
      case 'numbers': {
        const box = el('div', 'mnum');
        const paint = () => {
          const s = x.sample(), cls = s.level === 'bad' ? 'red' : s.level === 'warn' ? 'amb' : '';
          const one = (v, unit) => { const n = span(cls); n.append(el('b', '', v), document.createTextNode(unit)); return n; };
          box.replaceChildren(...[s.ms === null || s.ms === undefined ? null : one(o.num(s.ms, 0), 'ms'), kind === 'ssh' || !(s.fps >= 2) ? null : one(o.num(s.fps, 0), t('rs.js.sm.frames') + '/s'), kind === 'ssh' || !(s.kbps >= 50) ? null : one(o.num(s.kbps / 1000, s.kbps >= 10000 ? 0 : 1), 'Mbit/s')].filter(Boolean));
          if (!box.childElementCount) box.append(one('\u00a0', ''));          // the row keeps its height: nothing below may move under a finger when the first number comes
        };
        live.push(paint); paint();
        return box;
      }
      case 'keys': {
        const box = el('div', 'mkg' + (e.cols === 6 ? ' f' : ''));
        for (const [, chord, label] of x.items || (e.id === 'grid' ? KEY_GRID : F_KEYS)) box.append(button('', labelOf(label, t), () => { o.close(); x.press(chord); }));
        return box;
      }
      case 'hold': {
        const box = el('div', 'mkg h');
        for (const [mod, label] of x.items || HOLD_KEYS) {
          const st = x.state(mod), b = button(st === 'off' ? '' : 'on', labelOf(label, t), () => { x.press(mod); draw(); });
          b.setAttribute('aria-pressed', String(st !== 'off'));
          if (st !== 'off') b.append(el('small', '', t(st === 'lock' ? 'rs.js.hold_locked' : 'rs.js.hold_once')));
          box.append(b);
        }
        return box;
      }
      case 'own': {
        const box = el('div', 'mown');
        for (const k of x.list()) {
          const line = el('div', 'mo'); line.dataset.id = k.id;
          const grip = span('gr'); grip.dataset.grip = '1'; grip.title = t('rs.js.sm.move'); grip.append(sign('grip'));
          line.append(grip, button('grow', k.label, () => { o.close(); x.press(k.id); }), iconButton('x', t('rs.js.sm.remove'), () => { x.remove(k.id); draw(); }));
          box.append(line);
        }
        sortable(box, (ids) => { x.order(ids); draw(); });
        return box;
      }
      case 'transfers': return (x.list() || []).map((f) => {
        const line = el('div', 'fx'), mid = el('div', 'grow'), bar = el('div', 'xbar'), fill = el('i');
        fill.style.setProperty('--v', String(Math.round((f.share || 0) * 100)) + '%'); bar.append(fill);
        mid.append(span('cut', f.text), bar); line.append(sign('upload'), mid);
        if (f.cancel) line.append(iconButton('x', t('rs.js.send.cancel'), () => { f.cancel(); o.close(); }));
        return line;
      });
      default: return null;
    }
  }
  draw();
  return { node, refresh: draw, tick: () => { for (const f of live) f(); } };
}

/** Drag a line of a list to a new place by its grip; tells the new order of the ids. */
export function sortable(box, done) {
  box.addEventListener('pointerdown', (e) => {
    const grip = e.target.closest('[data-grip]'), it = e.target.closest('[data-id]');
    if (!it || !grip) return;
    e.preventDefault();
    const x = e.clientX, y = e.clientY; let moved = false;
    const move = (v) => {
      if (!moved && Math.hypot(v.clientX - x, v.clientY - y) < 6) return;
      moved = true; it.classList.add('lift');
      const over = document.elementsFromPoint(v.clientX, v.clientY).map((n) => n.closest('[data-id]')).find((n) => n && n !== it && n.parentElement === box);
      if (over) { const list = [...box.children]; box.insertBefore(it, list.indexOf(it) < list.indexOf(over) ? over.nextSibling : over); }
    };
    const up = () => {
      removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up);
      it.classList.remove('lift');
      if (moved) done([...box.querySelectorAll(':scope > [data-id]')].map((n) => n.dataset.id));
    };
    addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up);
  });
}
