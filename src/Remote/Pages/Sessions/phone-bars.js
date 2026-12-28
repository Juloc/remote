/* =====================================================================
 * The phone view of a session (the approved plan of the look, parts 3 and 4): the picture fills the screen, there is no bar at the top. One flat row lies at the bottom edge, directly above the soft keyboard
 * when it is open (phone-row.js). The three dots open one sheet directly above the row: the strip of the parts (signs only, all the same size) lies at its bottom and never moves, the content is as high as it is,
 * up to the top, then it scrolls. What a part holds comes from the one list of the session (session-actions.js), drawn by phone-menu.js; what an entry does is the provider below. The mark at the left opens the
 * machines in the same kind of sheet. Nothing here writes markup from text (SEC-05): words are text, signs are constants.
 * ===================================================================== */
import { el, door } from './session-core.js';
import { sign } from './session-signs.js';
import { menusOf, entriesOf, HOLD_KEYS } from './session-actions.js';
import { notesText } from './bar-handlers.js';
import { serverMark } from '../c/ServerMark.js';
import { drawMenu, button, row } from './phone-menu.js';
import { createRow } from './phone-row.js';
import { CHOOSER, ROW_ID, ownKey, identity } from './phone-keys.js';
import { DEFAULT_ROWS } from './key-rows.js';
import { keepFromStage } from './session-frame.js';
import { appChoices } from './remote-apps.js';
import { sideways } from './phone-land.js';
import { fmtNumber } from './i18n.js';
import { loadShort, loadTitle, columns, rowsNode } from './load-view.js';

const LAST = 'rs.ph.part', NUMBERS = 'rs.numbers';
const read = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k, v) => { try { localStorage.setItem(k, v); } catch { /* this page only */ } };
/** The panels of side-panel.js and the part of the sheet each one stands in. */
const PANEL_PART = { clip: 'clip', files: 'files', vault: 'net' };

/**
 * @param {object} a  { t, kind, rows (KeyRows), panel (side-panel.js), name, machine, vault, reconnect, extra?, end, back, diag?: {audio, clip}, sessions, fitKeys?, taskbar, ph } and ph (the page's own things):
 * { numbers(): [ms, fps, kbps, level], keyboard: {toggle(), shown()}, touch: {mode(), setMode(m), speed(), setSpeed(v), settings()} (a picture), zoom: {percent(), fixed(), step(d), set(p)}, res, picture, fps, kbMove, kbKind, autoKb,
 *   perfLine, sound, sender, font, term: {search, copy, paste, openUrl, layout}, show, fullscreen, quick, land(): boolean, mark: {colour, label, sign, key} }
 */
export function buildPhoneBars(frame, a) {
  const t = a.t, rows = a.rows, ph = a.ph, terminal = a.kind === 'ssh', root = frame.bot.parentElement;
  const signal = frame.bandSignal;
  const state = { part: null, page: null, choose: false, groups: [], apps: null, last: read(LAST) || 'keys', own: [], tabs: null };

  /* ---------- sideways the row is a column at the right ---------- */
  const placed = () => root.classList.toggle('ph-land', sideways({ width: innerWidth, height: innerHeight, orientation: screen.orientation?.type }));
  placed();

  /* ---------- the row ---------- */
  const mark = serverMark({ key: ph.mark.key, name: a.name, sign: ph.mark.sign, colour: ph.mark.colour, label: ph.mark.label, small: true }, root);
  const loadWords = { t, num: fmtNumber };
  const bar = createRow({
    t, rows, terminal, mark,
    has: (action) => !!rows.o.actions[action], touchMode: () => (ph.touch ? ph.touch.mode() : 'pad'), land: () => root.classList.contains('ph-land'),
    onMark: () => (state.part === 'machines' ? shut() : machines()),
    onLoad: () => (state.part === 'net' ? shut() : open('net')),
    onMore: () => (state.part && state.part !== 'machines' ? shut() : open(state.last)),
    onKeyboard: () => ph.keyboard.toggle(), onAdd: () => { open('keys'); state.choose = true; draw(); },
    onEdit: (on) => { if (!on && state.choose) shut(); }, onUsed: () => ph.used?.(),
  });
  frame.bot.append(bar.node);

  /* ---------- the sheet ---------- */
  const sheet = el('div', 'psh'); sheet.hidden = true;
  const body = el('div', 'psb'), strip = el('div', 'pst');
  body.addEventListener('pointerdown', (e) => { if (!e.target.closest('input,textarea,select,summary,[data-dock]')) e.preventDefault(); });          // the soft keyboard stays
  sheet.append(body, strip); root.append(sheet);
  keepFromStage(sheet);

  const parts = menusOf({ kind: a.kind, device: 'phone' });
  const entries = (id) => entriesOf(id, { kind: a.kind, device: 'phone', can });

  function drawStrip() {
    if (state.part === 'machines') {
      strip.replaceChildren(button('wd', () => a.back(), sign('grid'), el('span', '', t('rs.js.ph.all_machines'))), button('wd', () => { shut(); a.end(); }, sign('x'), el('span', '', t('rs.js.sm.disconnect'))));
      return;
    }
    // the same six buttons stay in place while the parts change: only the pressed one moves
    if (strip.firstElementChild?.dataset.part !== parts[0].id) {
      strip.replaceChildren(...parts.map((m) => {
        const b = button('', () => (state.part === m.id && !state.choose && !state.page ? shut() : open(m.id)), sign(m.sign));
        b.dataset.part = m.id; b.title = t(m.text); b.setAttribute('aria-label', t(m.text)); b.disabled = m.off;
        return b;
      }));
    }
    for (const b of strip.children) { const on = b.dataset.part === state.part; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); b.classList.toggle('mic', b.dataset.part === 'sound' && !!ph.sound?.mic.on()); }
  }

  function open(id) {
    const known = parts.find((m) => m.id === id && !m.off) ? id : 'keys';
    if (state.part !== known) leave();
    state.part = known; state.page = null; state.choose = false; state.last = known; write(LAST, known);
    draw(); body.scrollTop = 0;
  }
  function machines() { leave(); state.part = 'machines'; state.page = null; state.choose = false; draw(); loadMachines(); }
  /** What a panel of the side panel showed in the sheet goes back to it. */
  function leave() {
    const id = a.panel.current();
    if (!id || !PANEL_PART[id]) return;
    const part = state.part;
    state.part = null; a.panel.close(); state.part = part;          // (the panel tells the sheet it went: not the part that closes it)
  }
  function shut() {
    if (!state.part) return;
    leave(); state.part = null; state.page = null; state.choose = false;
    sheet.hidden = true; body.replaceChildren(); bar.open(null);
  }

  const title = (text, back) => { const d = el('div', 'mp'); const b = button('mb', back, sign('left')); b.setAttribute('aria-label', t('rs.js.ph.back')); d.append(b, el('b', '', text)); return d; };

  function draw() {
    if (!state.part) return;
    const at = body.scrollTop, box = el('div', 'xmn m-' + state.part);
    if (state.part === 'machines') box.append(machineTiles());
    else if (state.choose) box.append(...chooser());
    else if (state.page) box.append(title(state.page.title, () => { state.page = null; draw(); }), ...state.page.build());
    else {
      box.append(...drawMenu({ t, terminal, entries: entries(state.part), p: provider, done: shut, again: draw, page: (name, build) => { state.page = { title: name, build }; draw(); } }));
      if (state.part === 'term') box.prepend(...tabChips());
      box.prepend(el('h2', 'pt', t(parts.find((m) => m.id === state.part).text)));          // the strip has signs only: the sheet says which part it is
      if (state.part === 'keys') box.append(...fitSection());
    }
    const known = state.part === 'net' && !state.page ? a.info.load().load : null;
    if (known) box.querySelector('.mnum')?.after(rowsNode(known, loadWords));
    body.replaceChildren(box);
    sheet.hidden = false; drawStrip(); bar.open(state.part);
    dock(); body.scrollTop = at;
  }
  /** The clipboard, the files and the vault are the panels of side-panel.js: their places stand in the sheet. */
  function dock() {
    for (const hole of body.querySelectorAll('[data-dock]')) {
      const id = hole.dataset.dock === 'clips' ? 'clip' : hole.dataset.dock;
      if (id === 'transfers') continue;
      if (a.panel.current() === id) hole.append(a.panel.slot(id)); else a.panel.open(id);
    }
  }
  // a tap on the picture closes the sheet and does nothing else there; while the row is being changed it ends that
  const onPicture = (e) => {
    if (!state.part && !bar.editing()) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (e.type === 'touchstart' || (e.type === 'pointerdown' && e.pointerType === 'mouse')) { bar.stopEdit(); shut(); }
  };
  for (const type of ['touchstart', 'touchend', 'pointerdown', 'mousedown', 'click']) frame.stage.addEventListener(type, onPicture, { capture: true, passive: false, signal });

  /* ---------- the parts that draw themselves ---------- */
  const can = (id) => {
    switch (id) {
      case 'numbersTop': case 'reconnect': case 'disconnect': case 'editRow': case 'grid': case 'fkeys': case 'hold': case 'own': case 'texts': case 'fullscreen': return true;
      case 'numbers': return true;
      case 'extra': return !!a.extra && !terminal;
      case 'onPc': return !!a.elsewhere;
      case 'notes': return !!a.notes;
      case 'logout': return true;
      case 'rotate': return !!ph.rotate && !!screen.orientation?.lock;
      case 'redraw': return !!ph.redraw;
      case 'programs': return !!a.machine;
      case 'password': return !!a.vault;
      case 'edit': return !!ph.editHref;
      case 'diag': return !!a.diag;
      case 'kbMove': case 'kbKind': case 'autoKb': return !!ph.kbMove;
      case 'fitKeys': return !!a.fitKeys && (terminal || !!a.machine);
      case 'finger': return !!ph.touch;
      case 'touchSettings': return !!ph.touch;
      case 'zoom': case 'zoomSteps': return !!ph.zoom;
      case 'resolution': return !!ph.res;
      case 'fixedSizes': return !!ph.res && !!ph.res.value();
      case 'picture': return !!ph.picture;
      case 'fps': return !!ph.fps;
      case 'show': return !!ph.show && !!ph.show.state()?.available;
      case 'perfLine': return !!ph.perfLine;
      case 'search': return !!ph.term;
      case 'font': return !!ph.font;
      case 'newTab': return !!ph.term?.layout && ph.term.layout.canAdd();
      case 'closePane': return !!ph.term?.layout && ph.term.layout.count() > 1;
      case 'copy': case 'paste': case 'openUrl': return !!ph.term;
      case 'sound': case 'volume': case 'diagSound': return !!ph.sound;
      case 'mic': return !!ph.sound?.mic.can();
      case 'files': return !!ph.files;
      case 'sendFile': return !ph.files && !!ph.sender?.files;
      case 'sendFolder': return !ph.files && !!ph.sender?.folder;
      case 'photo': return !ph.files && !!ph.sender?.photo;
      case 'clips': return true;
      case 'autoPaste': return !!ph.sender?.autoPaste;
      default: return false;
    }
  };

  const provider = {
    numbers: () => ph.numbers(),
    on: (id) => ({ numbersTop: numbersOn, autoKb: () => ph.autoKb.on(), fitKeys: () => a.fitKeys.on(), perfLine: () => ph.perfLine.on(), sound: () => ph.sound.on(), mic: () => ph.sound.mic.on(), autoPaste: () => ph.sender.autoPaste.on() }[id] || (() => false))(),
    value: (id) => ({
      finger: () => ph.touch.mode(), speed: () => ph.touch?.speed(), zoom: () => ph.zoom.percent(), zoomSteps: () => (ph.zoom.fixed() ? null : ph.zoom.percent()), font: () => ph.font.size(),
      resolution: () => (ph.res.value() ? 'fixed' : 'window'), fixedSizes: () => ph.res.value(), picture: () => (ph.picture.value() ? 'fast' : 'sharp'), fps: () => ph.fps.value(), show: () => ph.show.state().mode,
      kbMove: () => ph.kbMove.value(), kbKind: () => ph.kbKind.value(), volume: () => ph.sound.volume(),
    }[id] || (() => undefined))(),
    choices: (id) => ({
      zoomSteps: () => [75, 100, 125, 150, 200].map((v) => [v, v + ' %', ph.zoom.fixed()]),
      fixedSizes: () => ph.res.list().map((v) => [v, v.replace('x', ' \u00d7 ')]),
      fps: () => ph.fps.list(),
      kbKind: () => [['normal', t('rs.js.ph.kbk_normal')], ['rich', t('rs.js.ph.kbk_rich')], ['direct', t('rs.js.ph.kbk_direct')]],
    }[id]?.()),
    fixed: () => ph.zoom.fixed(),
    set(id, v) {
      ({
        numbersTop: () => setNumbers(v), autoKb: () => ph.autoKb.set(v), fitKeys: () => a.fitKeys.toggle(), perfLine: () => ph.perfLine.toggle(), sound: () => ph.sound.toggle().then(draw), mic: () => ph.sound.mic.toggle().then(draw), autoPaste: () => ph.sender.autoPaste.set(v),
        finger: () => { ph.touch.setMode(v); bar.draw(); }, speed: () => ph.touch.setSpeed(v), zoomStep: () => ph.zoom.step(v), zoomSteps: () => ph.zoom.set(v), fontStep: () => ph.font.step(v),
        resolution: () => ph.res.set(v === 'fixed' ? ph.res.list()[0] : '').then(draw), fixedSizes: () => ph.res.set(v).then(draw), picture: () => ph.picture.set(v === 'fast').then(draw), fps: () => ph.fps.set(v), show: () => ph.show.set(v),
        kbMove: () => ph.kbMove.set(v), kbKind: () => ph.kbKind.set(v), volume: () => ph.sound.setVolume(v),
      }[id] || (() => {}))();
    },
    run(id) {
      ({
        reconnect: () => a.reconnect(), extra: () => a.extra(), disconnect: () => (ph.leave || a.end)(), logout: () => a.end(), onPc: () => a.elsewhere(), rotate: () => ph.rotate(), redraw: () => ph.redraw(), edit: () => { location.href = ph.editHref; }, password: () => a.vault(), editRow: () => bar.startEdit(),
        touchSettings: () => ph.touch.settings(), fullscreen: () => ph.fullscreen(),
        search: () => ph.term.search(), newTab: () => ph.term.layout.add(), closePane: () => ph.term.layout.closeTab(), copy: () => ph.term.copy(), paste: () => ph.term.paste(), openUrl: () => ph.term.openUrl(),
        sendFile: () => ph.sender.files(), sendFolder: () => ph.sender.folder(), photo: () => ph.sender.photo(),
      }[id] || (() => {}))();
    },
    press: (chordText) => rows.run({ type: 'chord', value: chordText }),
    hold: (mod) => rows.sticky.get(mod),
    tapHold: (mod) => rows.run({ type: 'mod', value: mod }),
    page(id) {
      if (id === 'programs') return programsPage();
      if (id === 'texts') return textsPage();
      if (id === 'notes') return [notesText(a.notes)];
      if (id === 'diag' || id === 'diagSound') return [...(ph.sound && a.diag.audio ? [row('vol', t('rs.js.diag_audio'), () => { shut(); a.diag.audio(); })] : []), ...(id === 'diag' && a.diag.clip ? [row('clip', t('rs.js.diag_clip'), () => { shut(); a.diag.clip(); })] : [])];
      return [];
    },
    own: () => ownKeys(),
  };

  /** The person's own keys and texts (the grid "keys" of key-rows.js; what the default already holds is not theirs). */
  const standard = new Set(DEFAULT_ROWS.find((r) => r.id === 'keys').items.map((k) => identity(k) + '|' + (k.scope || '')));
  const gridRow = () => rows.rows.find((r) => r.id === 'keys');
  const mine = (types) => gridRow().items.filter((k) => types.includes(k.type) && !standard.has(identity(k) + '|' + (k.scope || '')));
  function saveGrid(items) { rows.rows = rows.rows.map((r) => (r.id === 'keys' ? { ...r, items } : r)); rows.save(); rows.paint(); }
  function ownKeys() {
    const list = mine(['chord', 'seq']), box = el('div', 'mown');
    for (const def of list) {
      const o = el('div', 'mo'); o.dataset.id = identity(def);
      const grip = el('span', 'gr'); grip.title = t('rs.js.ph.move'); grip.append(sign('grip'));
      const run = button('grow', () => { shut(); rows.run(def); }, document.createTextNode(rows.labelOf(def)));
      const x = button('mx', () => { saveGrid(gridRow().items.filter((k) => k !== def)); draw(); }, sign('x')); x.setAttribute('aria-label', t('rs.js.keyrows.delete'));
      o.append(grip, run, x); box.append(o);
      drag(grip, o, box, () => { const order = [...box.children].map((n) => list.find((k) => identity(k) === n.dataset.id)).filter(Boolean); const rest = gridRow().items.filter((k) => !list.includes(k)); saveGrid([...rest, ...order]); draw(); });
    }
    return list.length ? [box] : [el('p', 'mout', t('rs.js.ph.no_own'))];
  }
  function drag(grip, node, box, done) {
    grip.addEventListener('pointerdown', (e) => {
      e.preventDefault(); e.stopPropagation();
      try { grip.setPointerCapture(e.pointerId); } catch { /* a drawn event */ }
      node.classList.add('lift');
      const move = (v) => { const over = document.elementsFromPoint(v.clientX, v.clientY).map((n) => n.closest('.mo')).find((n) => n && n !== node && n.parentElement === box); if (over) { const l = [...box.children]; box.insertBefore(node, l.indexOf(node) < l.indexOf(over) ? over.nextSibling : over); try { grip.setPointerCapture(v.pointerId); } catch { /* none */ } } };
      const up = () => { grip.removeEventListener('pointermove', move); grip.removeEventListener('pointerup', up); grip.removeEventListener('pointercancel', up); node.classList.remove('lift'); done(); };
      grip.addEventListener('pointermove', move); grip.addEventListener('pointerup', up); grip.addEventListener('pointercancel', up);
    });
  }
  const input = (placeholder, max) => { const i = el('input', 'mfi'); i.type = 'text'; i.placeholder = placeholder; i.maxLength = max; i.autocomplete = 'off'; i.autocapitalize = 'off'; i.spellcheck = false; i.setAttribute('aria-label', placeholder); i.addEventListener('keydown', (e) => e.stopPropagation()); return i; };
  function textsPage() {
    const list = mine(['text']);
    const out = list.map((def) => row('text', rows.labelOf(def), () => { shut(); rows.run(def); }));
    const field = input(t('rs.js.ph.new_text'), 200);
    const add = button('mb', () => { const v = field.value.trim(); if (!v) return; saveGrid([...gridRow().items, { label: v.slice(0, 24), type: 'text', value: v }]); draw(); }, document.createTextNode(t('rs.js.ph.add')));
    const form = el('div', 'mf'); form.append(field, add);
    return [...out, form];
  }
  /** The programs of the machine (with an agent): the open windows, and what can be started. */
  function programsPage() {
    const out = [];
    for (const g of state.groups) for (const w of g.windows.slice(0, 20)) {
      const line = el('div', 'mo');
      const go = button('grow', () => { shut(); a.taskbar.activate(w); }, document.createTextNode(String(w.title || g.name).slice(0, 60)));
      const x = button('mx', () => { a.taskbar.close(w); shut(); }, sign('x')); x.setAttribute('aria-label', t('rs.js.wb_close'));
      line.append(go, x); out.push(line);
    }
    out.push(el('div', 'mc', t('rs.js.wb_add')));
    if (!state.apps) { out.push(el('p', 'mout', t('rs.js.files_loading'))); a.taskbar.loadApps().then((apps) => { state.apps = appChoices(apps); if (state.page) draw(); }); }
    else if (!state.apps.length) out.push(el('p', 'mout', t('rs.js.wb_none')));
    else for (const p of state.apps) out.push(row('play', p.label, () => { shut(); a.taskbar.launch(p.id); }));
    return out;
  }
  /** The keys that fit the program in front (key-sets.js): their own block in "Keys", so the row does not change under the finger. */
  function fitSection() {
    const fit = rows.fit;
    if (!fit || !rows.fitOn || !a.fitKeys) return [];
    const box = el('div', 'pe');
    for (const def of fit.items) box.append(button('pek', () => { shut(); rows.run(def); }, document.createTextNode(rows.labelOf(def))));
    return [el('div', 'mc', t('rs.js.fit.for', { name: fit.name })), box];
  }
  function tabChips() {
    const l = ph.term?.tabs;
    if (!l || l.list().length < 2) return [];
    const box = el('div', 'mch');
    for (const tab of l.list()) box.append(button(tab.on ? 'on' : '', () => { l.select(tab.index); draw(); }, document.createTextNode(tab.name)));
    return [box];
  }

  /* ---------- changing the row: the choice behind "+" ---------- */
  function chooser() {
    let held = [];
    const chosen = new Set(bar.items().map(identity));
    const chip = (def, text, name) => { const on = chosen.has(identity(def)); const b = button('pek' + (on ? ' sel' : ''), () => { bar.toggle(def); draw(); }, name ? sign(name) : null, document.createTextNode(text)); b.setAttribute('aria-pressed', String(on)); return b; };
    const SIGN = { pastetext: 'paste', touchmode: ph.touch && ph.touch.mode() === 'pad' ? 'pad' : 'tap', photo: 'image', sendfile: 'upload', sendfolder: 'folder', clip: 'clip', fullscreen: 'full', zoomout: 'minus', zoomin: 'plus' };
    const WORD = { pastetext: 'rs.js.paste', touchmode: 'rs.js.touch_mode', photo: 'rs.js.l_photo_send', sendfile: 'rs.js.l_file_send', sendfolder: 'rs.js.l_folder_send', clip: 'rs.js.clipboard', fullscreen: 'rs.js.keyrows.a_fullscreen', zoomout: 'rs.js.zoom_out', zoomin: 'rs.js.zoom_in' };
    const NAMES = { 'chord|delete': 'rs.js.ph.k_del', 'chord|ctrl+c': 'rs.js.ph.k_ctrlc', 'mod|ctrl': 'rs.js.ph.k_ctrl', 'mod|shift': 'rs.js.ph.k_shift' };
    const make = el('div', 'pmk');
    for (const [mod, label] of HOLD_KEYS) {
      const b = button('pek', () => { held = held.includes(mod) ? held.filter((x) => x !== mod) : [...held, mod]; b.classList.toggle('sel', held.includes(mod)); }, document.createTextNode(label.startsWith('rs.') ? t(label) : label));
      make.append(b);
    }
    const field = input('T', 12); field.setAttribute('aria-label', t('rs.js.ph.key'));
    const add = button('mb', () => {
      const def = ownKey(held, field.value);
      if (!def) return;
      if (def.value.includes('+') && !gridRow().items.some((k) => identity(k) === identity(def))) saveGrid([...gridRow().items, def]);
      if (!bar.items().some((k) => identity(k) === identity(def))) bar.toggle(def);
      draw();
    }, sign('plus'), document.createTextNode(t('rs.js.ph.add')));
    make.append(field, add);
    const own = mine(['chord', 'seq', 'text']);
    const group = (head, list) => { const box = el('div', 'pe'); box.append(...list); return [el('div', 'mc', t(head)), box]; };
    const reset = button('mb', () => { rows.rows = rows.rows.filter((r) => r.id !== ROW_ID); rows.save(); bar.draw(); draw(); }, document.createTextNode(t('rs.js.ph.reset')));
    const label = (def) => (def.type === 'action' ? t(WORD[def.value] || def.label) : NAMES[identity(def)] ? t(NAMES[identity(def)]) : def.label);
    return [el('div', 'mc', t('rs.js.sm.own')), make, ...(own.length ? [(() => { const box = el('div', 'pe'); box.append(...own.map((def) => chip(def, rows.labelOf(def)))); return box; })()] : []),
      ...group('rs.js.keys', CHOOSER.keys.map((def) => chip(def, label(def)))), ...group('rs.js.ph.combos', CHOOSER.combos.map((def) => chip(def, label(def)))),
      ...group('rs.js.ph.functions', CHOOSER.actions.filter((d) => !!rows.o.actions[d.value] && !(terminal && d.value === 'touchmode')).map((def) => chip(def, label(def), SIGN[def.value]))), reset];
  }

  /* ---------- the machines ---------- */
  let machineList = null;
  async function loadMachines() {
    const r = await door('GET', '/api/remote/machines');
    machineList = r.ok && Array.isArray(r.data.machines) ? r.data.machines : [];
    if (state.part === 'machines') draw();
  }
  function machineTiles() {
    const box = el('div', 'xsw');
    const open = new Set(a.sessions.list().map((s) => String(s.href || '').split('?')[0]));
    const list = machineList || [{ id: ph.mark.key, name: a.name, kind: a.kind }];
    for (const m of list) {
      const href = `/session/${m.id}` + (m.kind === 'ssh' ? '/terminal' : ''), here = m.id === ph.mark.key;
      const icon = serverMark({ key: m.id, name: m.name, sign: m.icon || (m.kind === 'ssh' ? 'terminal' : 'monitor'), colour: m.colour, label: m.label }, root);
      const name = el('span', 'n'); name.append(el('span', 'cut', m.name), here || open.has(href) ? el('small', '', t('rs.js.ph.open')) : '');
      // the last picture the server keeps of it (still.js, term-still.js), or its mark large
      const pic = el('span', 'xth');
      if (m.picture) { const img = el('img'); img.alt = ''; img.src = `/api/remote/picture/${encodeURIComponent(m.id)}?v=${Number(m.picture)}`; pic.append(img); } else pic.append(serverMark({ key: m.id, name: m.name, sign: m.kind === 'ssh' ? 'terminal' : 'monitor', colour: m.colour, label: m.label }, root));
      const line = el('span', 'who'); if (m.picture) line.append(icon); line.append(name);          // without a picture the mark stands there already, large
      const b = button(here ? 'on' : '', () => { shut(); if (!here) a.sessions.open({ href, name: m.name }); }, pic, line); b.title = m.name;
      box.append(b);
    }
    return box;
  }

  /* ---------- the numbers and the message over the picture ---------- */
  const net = el('div', 'pnet'), msgBox = el('div', 'phmsg'); msgBox.append(frame.msg.node); keepFromStage(msgBox);
  frame.stage.append(net);
  // the messages lie directly above the key row (so above the soft keyboard); an open sheet stands on top of them, never over them
  root.append(msgBox);
  const room = new ResizeObserver(() => root.style.setProperty('--mh', msgBox.offsetHeight + 'px'));
  room.observe(msgBox);
  frame.msg.redraw();
  let numbers = read(NUMBERS) === '1';
  const numbersOn = () => numbers;
  function setNumbers(on) { numbers = !!on; write(NUMBERS, numbers ? '1' : '0'); paintNumbers(); }
  function paintNumbers() {
    net.hidden = !numbers;
    if (!numbers) return;
    const [ms, fps, kbps, level] = ph.numbers();
    net.className = 'pnet ' + (level === 'bad' ? 'red' : level === 'warn' ? 'amb' : '');
    net.textContent = ph.line(ms, fps, kbps); net.hidden = !net.textContent;
  }
  /* the load of the machine: the columns in the row, and the open sheet's rows go on */
  let loadSig = '';
  function paintLoad() {
    const { load, old } = a.info.load(), short = loadShort(load, t), title = loadTitle(load, loadWords), sig = title + old;
    if (sig === loadSig) return;
    loadSig = sig; bar.load(short.length ? columns(short) : null, title, old); bar.fit();
    const open = body.querySelector('.ldl');
    if (open) { if (load) open.replaceWith(rowsNode(load, loadWords)); else open.remove(); }
  }
  const tick = setInterval(() => {
    paintNumbers(); paintLoad();
    if (state.part === 'net' && !state.page) { const old = body.querySelector('[data-live]'); if (old) { const fresh = drawMenu({ t, terminal, entries: entries('net').filter((e) => e.type === 'numbers'), p: provider, done: shut, again: draw, page() {} })[0]; old.replaceWith(fresh); } }
  }, 1000);
  paintNumbers();

  /* ---------- what follows the state of the page ---------- */
  rows.onPaint = () => bar.draw();
  const resize = () => { placed(); bar.fit(); };
  addEventListener('resize', resize, { signal });
  screen.orientation?.addEventListener('change', resize, { signal });
  signal.addEventListener('abort', () => { clearInterval(tick); rows.onPaint = () => {}; a.panel.setDock(null); sheet.remove(); net.remove(); room.disconnect(); msgBox.remove(); root.style.removeProperty('--mh'); root.classList.remove('ph-land'); });
  bar.draw(); bar.keyboard(false);
  requestAnimationFrame(() => bar.draw());

  // last: a panel that is open already (the layout changed) is drawn at once, so all above must stand
  a.panel.setDock({
    show(id, slot) {
      const hole = body.querySelector(`[data-dock="${id === 'clip' ? 'clips' : id}"]`);
      if (hole) { if (slot.parentElement !== hole) hole.append(slot); return; }
      const part = PANEL_PART[id];
      if (!part) return;
      if (state.part !== part) { state.part = part; state.page = null; state.choose = false; state.last = part; }
      if (id === 'vault') state.page = { title: t('rs.js.vault'), build: () => { const h = el('div', 'mdock'); h.dataset.dock = 'vault'; return [h]; } };
      draw();
    },
    hide() { if (state.part && body.querySelector('[data-dock]')) shut(); },
  });

  return {
    /** The keyboard of the phone opened or closed. */
    typing(on) { bar.keyboard(on); requestAnimationFrame(() => bar.fit()); },
    renderWindows(groups, st) { state.groups = st && st.available ? groups : []; if (state.part && state.page === null) draw(); },
    setMicLive(on) { bar.mic(on); if (state.part) drawStrip(); },
    paintInfo() { if (state.part) draw(); },
    paintLoad,
    toggleMenu: () => (state.part ? shut() : open(state.last)),
    closeSheets: shut, only() {},
    bandChanged: () => frame.syncBand(),
  };
}
