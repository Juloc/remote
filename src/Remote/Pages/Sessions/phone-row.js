/* =====================================================================
 * The one row of a phone (the approved plan of the look, part 3): the mark of the machine, the keys (they scroll, the last one cut at the edge), the menu and the keyboard. A long press changes the row in place:
 * the keys wiggle, each has a cross, a drag orders them, "+" at the end opens the choice, "Done" stands where the menu and the keyboard stood. What the keys are is in phone-keys.js; a key runs through KeyRows
 * (key-rows.js), so hold keys, texts and actions work as everywhere. Every name is set as text (SEC-05).
 * ===================================================================== */
import { el } from './session-core.js';
import { sign } from './session-signs.js';
import { rowKeys, withEnter, withRow, toggleKey, shownKeys, extraWidth, identity, MODS } from './phone-keys.js';

export const HOLD_MS = 450;
const MOVE_PX = 8, DRAG_PX = 6, EDGE_PX = 28;

/**
 * @param {{t: Function, rows: object (KeyRows), terminal: boolean, has: (action:string)=>boolean, touchMode: ()=>string, land: ()=>boolean, mark: Node, onMark: ()=>void, onMore: ()=>void,
 *   onKeyboard: ()=>void, onAdd: ()=>void, onEdit: (on:boolean)=>void, onUsed: ()=>void}} a
 */
export function createRow(a) {
  const t = a.t, rows = a.rows;
  const node = el('div', 'prow');
  const button = (cls, name, label, run) => {
    const b = el('button', 'pk ' + cls); b.type = 'button'; b.title = label; b.setAttribute('aria-label', label);
    if (name) b.append(sign(name));
    b.addEventListener('pointerdown', (e) => e.preventDefault());          // the soft keyboard stays as it is
    b.addEventListener('click', run);
    return b;
  };
  const who = button('pwho', null, t('rs.js.ph.machines'), () => { if (!edit) a.onMark(); });
  who.append(a.mark);
  // how busy the machine is: three small columns beside its mark, so nothing covers the picture or the terminal; a tap shows the sizes
  const load = button('pld', null, '', () => { if (!edit) a.onLoad(); }); load.hidden = true;
  const keys = el('div', 'psc'); keys.setAttribute('role', 'toolbar'); keys.setAttribute('aria-label', t('rs.js.keys'));
  const more = button('i a-more', 'more', t('rs.js.menu'), () => a.onMore());
  const kbb = button('i a-kb', 'kb', t('rs.js.device_keyboard'), () => a.onKeyboard());
  const done = el('button', 'pend', t('rs.js.keyrows.done')); done.type = 'button';
  done.addEventListener('pointerdown', (e) => e.preventDefault());
  done.addEventListener('click', () => stopEdit());
  const right = el('div', 'pright'); right.append(more, kbb, done);
  node.append(who, load, keys, right);

  let edit = false, pressed = 0, from = null, drag = null, scrolling = 0;

  const SEEN = 'rs.row.enter';          // the row was changed on this device since Enter stands in it
  const own = () => { let seen = false; try { seen = localStorage.getItem(SEEN) === '1'; } catch { /* as if not */ } return seen ? rowKeys(rows.rows) : withEnter(rowKeys(rows.rows)); };
  const items = () => shownKeys(own(), { terminal: a.terminal, has: a.has });
  /** Saves what the person made of the row; the keys this device does not show keep their place at the end. */
  function store(shown) {
    const all = own(), seen = new Set(items().map(identity));
    try { localStorage.setItem(SEEN, '1'); } catch { /* it comes back with the next visit */ }
    rows.rows = withRow(rows.rows, [...shown, ...all.filter((x) => !seen.has(identity(x)))]);
    rows.save(); draw();
  }

  const LABELS = { 'chord|delete': 'rs.js.ph.k_del', 'chord|ctrl+c': 'rs.js.ph.k_ctrlc', 'mod|ctrl': 'rs.js.ph.k_ctrl', 'mod|shift': 'rs.js.ph.k_shift' };
  const SIGNS = { pastetext: 'paste', photo: 'image', sendfile: 'upload', sendfolder: 'folder', clip: 'clip', fullscreen: 'full', zoomout: 'minus', zoomin: 'plus' };
  const NAMES = { pastetext: 'rs.js.paste', photo: 'rs.js.l_photo_send', sendfile: 'rs.js.l_file_send', sendfolder: 'rs.js.l_folder_send', clip: 'rs.js.clipboard', touchmode: 'rs.js.touch_mode', fullscreen: 'rs.js.keyrows.a_fullscreen', zoomout: 'rs.js.zoom_out', zoomin: 'rs.js.zoom_in' };
  /** What a key shows: its sign, else its name. */
  function face(def) {
    if (def.type === 'action') {
      const name = def.value === 'touchmode' ? (a.touchMode() === 'pad' ? 'pad' : 'tap') : SIGNS[def.value];
      return { sign: name || null, text: name ? '' : rows.labelOf(def), title: NAMES[def.value] ? t(NAMES[def.value]) : rows.labelOf(def) };
    }
    const key = LABELS[identity(def)];
    const text = key ? t(key) : def.label;
    return { sign: null, text, title: text };
  }

  function keyButton(def) {
    const f = face(def), b = el('button', 'pk' + ('←↑↓→'.includes(def.label) && def.label.length === 1 ? ' ar' : ''));
    b.type = 'button'; b.title = f.title; b.setAttribute('aria-label', f.title); b.dataset.id = identity(def);
    b.append(f.sign ? sign(f.sign) : document.createTextNode(f.text));
    if (def.type === 'mod') {
      const s = rows.sticky.get(def.value);
      if (s !== 'off') b.classList.add('on'); if (s === 'lock') b.classList.add('fix');
      b.setAttribute('aria-pressed', String(s !== 'off'));
    }
    if (edit) {
      const x = el('span', 'px'); x.setAttribute('role', 'button'); x.setAttribute('aria-label', t('rs.js.keyrows.delete') + ' ' + f.title); x.append(sign('x'));
      x.addEventListener('click', (e) => { e.stopPropagation(); store(toggleKey(items(), def)); });
      x.addEventListener('pointerdown', (e) => e.stopPropagation());
      b.append(x);
    }
    b.addEventListener('pointerdown', (e) => e.preventDefault());
    b.addEventListener('click', () => { if (edit) return; rows.run(def); a.onUsed(); });
    return b;
  }

  function draw() {
    const at = [keys.scrollLeft, keys.scrollTop];
    const nodes = items().map(keyButton);
    if (edit) { const add = button('i padd', 'plus', t('rs.js.keyrows.add'), () => a.onAdd()); nodes.push(add); }
    keys.replaceChildren(...nodes);
    node.classList.toggle('pedit', edit);
    fit(); [keys.scrollLeft, keys.scrollTop] = at; shade();
  }

  /** The keys get a little wider until the last one that shows is cut: one sees that the row scrolls. */
  function fit() {
    keys.style.setProperty('--ex', '0px');
    const land = a.land(), space = land ? keys.clientHeight : keys.clientWidth;
    const sizes = [...keys.querySelectorAll('.pk')].map((b) => (land ? b.offsetHeight : b.offsetWidth));
    keys.style.setProperty('--ex', extraWidth(sizes, space) + 'px');
  }
  /** A soft edge on each side where keys are out of view. */
  function shade() {
    const land = a.land(), at = land ? keys.scrollTop : keys.scrollLeft, max = land ? keys.scrollHeight - keys.clientHeight : keys.scrollWidth - keys.clientWidth;
    keys.classList.toggle('more-l', at > 2); keys.classList.toggle('more-r', at < max - 2);
  }
  keys.addEventListener('scroll', shade, { passive: true });

  /* ---------- changing the row in place ---------- */
  function startEdit(near) {
    if (edit) return;
    edit = true; rows.editorOpen = true; draw(); a.onEdit(true);
    if (near) keys.querySelector(`[data-id="${CSS.escape(near)}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  function stopEdit() {
    if (!edit) return;
    edit = false; rows.editorOpen = false; clearInterval(scrolling); draw(); a.onEdit(false);
  }
  const cancelPress = () => { clearTimeout(pressed); pressed = 0; };
  keys.addEventListener('pointerdown', (e) => {
    const b = e.target.closest('.pk');
    if (!b) return;
    from = { x: e.clientX, y: e.clientY };
    if (edit) { if (b.dataset.id) { drag = { node: b, moved: false, at: from }; try { b.setPointerCapture(e.pointerId); } catch { /* a drawn event */ } } return; }
    if (!b.dataset.id) return;
    cancelPress();
    pressed = setTimeout(() => {
      pressed = 0; navigator.vibrate?.(15);
      // the press that began the change must not also press the key
      const no = (c) => { c.stopPropagation(); c.preventDefault(); };
      keys.addEventListener('click', no, true);
      addEventListener('pointerup', () => setTimeout(() => keys.removeEventListener('click', no, true), 60), { once: true });
      startEdit(b.dataset.id);
    }, HOLD_MS);
  });
  keys.addEventListener('pointermove', (e) => {
    if (pressed && from && Math.hypot(e.clientX - from.x, e.clientY - from.y) > MOVE_PX) cancelPress();
    if (!drag) return;
    if (!drag.moved && Math.hypot(e.clientX - drag.at.x, e.clientY - drag.at.y) < DRAG_PX) return;
    drag.moved = true; drag.node.classList.add('lift'); drag.last = e;
    if (!scrolling) scrolling = setInterval(atEdge, 16);
    place(e);
  });
  /** The dragged key goes where the finger is. */
  function place(e) {
    const over = document.elementsFromPoint(e.clientX, e.clientY).map((n) => n.closest('.pk')).find((n) => n && n !== drag.node && n.parentElement === keys && n.dataset.id);
    if (!over) return;
    const list = [...keys.children];
    keys.insertBefore(drag.node, list.indexOf(drag.node) < list.indexOf(over) ? over.nextSibling : over);
    try { drag.node.setPointerCapture(e.pointerId); } catch { /* a drawn event */ }
  }
  /** At the edge of the row it scrolls along. */
  function atEdge() {
    if (!drag || !drag.last) return;
    const land = a.land(), r = keys.getBoundingClientRect(), at = land ? drag.last.clientY - r.top : drag.last.clientX - r.left, size = land ? r.height : r.width;
    const by = at < EDGE_PX ? -7 : at > size - EDGE_PX ? 7 : 0;
    if (by) { keys.scrollBy(land ? 0 : by, land ? by : 0); place(drag.last); }
  }
  function drop() {
    cancelPress(); clearInterval(scrolling); scrolling = 0;
    if (!drag) return;
    const moved = drag.moved, list = items(); drag.node.classList.remove('lift'); drag = null;
    if (moved) store([...keys.children].map((n) => list.find((x) => identity(x) === n.dataset.id)).filter(Boolean));
  }
  keys.addEventListener('pointerup', drop); keys.addEventListener('pointercancel', drop);
  keys.addEventListener('contextmenu', (e) => e.preventDefault());

  return {
    /** The columns of the machine's load and what they say; no columns: the place is gone. */
    load(columns, title, old) { load.hidden = !columns; load.title = title; load.setAttribute('aria-label', title); load.classList.toggle('is-old', old); if (columns) load.replaceChildren(columns); },
    node, keys, draw, fit, startEdit, stopEdit, store, items,
    editing: () => edit,
    /** A key in or out, from the choice. */
    toggle(def) {
      const had = items().some((x) => identity(x) === identity(def));
      store(toggleKey(items(), def));
      if (!had) { keys.scrollLeft = 1e5; keys.scrollTop = 1e5; shade(); }
    },
    keyboard(on) {
      kbb.replaceChildren(sign(on ? 'kbdown' : 'kb'));
      kbb.title = t(on ? 'rs.js.ph.kb_close' : 'rs.js.ph.kb_open'); kbb.setAttribute('aria-label', kbb.title); kbb.setAttribute('aria-pressed', String(on));
    },
    open(part) { more.classList.toggle('on', !!part && part !== 'machines'); who.classList.toggle('on', part === 'machines'); more.setAttribute('aria-expanded', String(!!part && part !== 'machines')); },
    mic(on) { more.classList.toggle('mic', on); },
  };
}

export { MODS };
