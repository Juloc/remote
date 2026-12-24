/* =====================================================================
 * The bar of a session on a PC (the approved look, part 1): one flat row - the machine's mark and name with the list to switch, then a sign and a word for Connection, Keys, Screen (a terminal: Terminal), Sound, Files and Clipboard,
 * in one set-in bar (variant B, chosen 24 Dec), the message line in the free room, the load of the machine as sizes with bars, full screen and the end. Narrow: fitRow below.
 * What the menus hold is the shared list (session-actions.js), drawn by pc-menu.js; the handlers are bar-handlers.js. Clipboard, the files of a terminal and the vault are the panels of side-panel.js, which stand under their word as menus.
 * Below the picture the programs of the machine stay as they were (bar-programs.js). Texts only as textContent (SEC-05).
 * ===================================================================== */
import { el, door } from './session-core.js';
import { sign } from './session-signs.js';
import { menusOf, linkNumbers } from './session-actions.js';
import { loadShort, loadTitle, toneOf, paintMeters, rowsNode } from './load-view.js';
import { createPop, createPopups, menuItem, place } from './pc-pop.js';
import { createMenu, button, iconButton, row } from './pc-menu.js';
import { barHandlers } from './bar-handlers.js';
import { appChoices } from './remote-apps.js';
import { markOf } from './session-mark.js';
import { fmtNumber } from './i18n.js';

const NUMBERS = 'rs.numbers';
export const loadNumbers = (storage) => { try { return storage.getItem(NUMBERS) === 'signs' ? 'signs' : 'numbers'; } catch { return 'numbers'; } };
export const saveNumbers = (storage, v) => { try { storage.setItem(NUMBERS, v); } catch { /* this page only */ } };

/**
 * How the row is made to fit (no DOM of its own): over() says whether it is still too wide; step(name) applies one step, back(name) takes it away again. The processor stays longest of the load, a name is whole or away (decision 58).
 * @returns the steps taken
 */
export function fitRow(over, step, back = () => {}) {
  const taken = [];
  for (const s of ['no-names', 'under', 'no-disk', 'no-ram', 'signs', 'tight', 'no-meter', 'no-title']) { if (!over()) break; step(s); taken.push(s); }
  // what went away may have made room: the bar beside its size again, then the names, as far as they fit
  for (const s of ['under', 'no-names']) if (taken.length > 2 && taken.includes(s)) { back(s); if (over()) { step(s); break; } taken.splice(taken.indexOf(s), 1); }
  return taken;
}

/** The levels of the link as the numbers' colour. */
const colour = (level) => (level === 'bad' ? 'red' : level === 'warn' ? 'amb' : '');

export function buildComputerBars(frame, a) {
  const t = a.t, root = frame.top.parentElement, signal = frame.bandSignal;
  const num = (n, d = 0) => fmtNumber(n, d);
  const terminal = a.kind === 'ssh';
  let mode = loadNumbers(localStorage), menu = null, openId = '', inTitle = false, deskX = 0;
  const back = () => { if (a.focus) a.focus(); };
  const pop = createPop({ root, signal, onClose: back });

  // ---- the row
  const name = button('xname', '', () => switcher(name));
  name.setAttribute('aria-haspopup', 'menu'); name.setAttribute('aria-expanded', 'false'); name.title = t('rs.js.sm.switch');
  name.append(markOf(a.colour, a.label, a.kind, 28), el('b', 'cut', a.name), sign('down', 's'));
  const words = el('div', 'xwds capsule'); words.setAttribute('role', 'menubar');
  const menus = menusOf({ kind: a.kind });
  const buttons = new Map();
  for (const m of menus) {
    const b = button('xwd capsule-item', '', null);
    b.dataset.menu = m.id; b.setAttribute('role', 'menuitem'); b.setAttribute('aria-haspopup', 'menu'); b.setAttribute('aria-expanded', 'false'); b.title = t(m.text); b.setAttribute('aria-label', t(m.text));
    b.append(sign(m.sign), el('span', '', t(m.text)));
    if (m.id === 'files') b.append(el('i', 'pc'));
    b.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse' && openId && openId !== m.id && anythingOpen()) show(m.id); });
    buttons.set(m.id, b); words.append(b);
  }
  const msgwrap = el('div', 'msgwrap'); msgwrap.append(frame.msg.node);
  const stat = button('xst', '', () => show('net'));
  stat.addEventListener('contextmenu', (e) => {
    e.preventDefault(); e.stopPropagation();
    const list = el('div', 'xmn');
    for (const [v, text, ic] of [['numbers', t('rs.js.sm.numbers'), 'activity'], ['signs', t('rs.js.sm.signs'), 'wifi']]) list.append(row(ic, text, () => { setNumbers(v); pop.close(); }, { sw: true, on: mode === v }));
    pop.open({ x: e.clientX, y: e.clientY }, list, { cls: 'mm' });
  });
  /* how busy the machine is (load-view.js): there only when something is known; a press shows the exact sizes, which go on while they are open */
  const load = button('xload', '', () => showLoad(load)); load.hidden = true;
  load.setAttribute('aria-haspopup', 'dialog'); load.setAttribute('aria-expanded', 'false');
  let loadRows = null, loadSig = '';
  function showLoad(anchor) {
    if (openId === 'load' && pop.isOpen()) { pop.close(); return; }
    const { load: now } = a.info.load();
    if (!now) return;
    a.panel.close();
    loadRows = el('div'); loadRows.append(rowsNode(now, { t, num }));
    pop.open(anchor, loadRows, { cls: 'mm', closed: () => { load.setAttribute('aria-expanded', 'false'); loadRows = null; if (openId === 'load') openId = ''; } });
    openId = 'load'; load.setAttribute('aria-expanded', 'true');
  }
  function paintLoad() {
    const { load: now, old } = a.info.load(), short = loadShort(now, t, num), title = loadTitle(now, { t, num }), sig = JSON.stringify([short, title]);
    load.classList.toggle('is-old', old);
    if (sig === loadSig) return;
    loadSig = sig;
    const was = load.hidden; load.hidden = !short.length;
    const anew = paintMeters(load, short);
    load.setAttribute('aria-label', title);
    if (loadRows) { if (now) loadRows.replaceChildren(rowsNode(now, { t, num })); else pop.close(); }
    if (anew || was !== load.hidden) fit();
  }
  const full = iconButton('full', t('rs.js.fullscreen'), () => a.fullscreen(), 'full');
  document.addEventListener('fullscreenchange', () => full.firstElementChild?.replaceWith(sign(document.fullscreenElement ? 'fullexit' : 'full')), { signal });
  const cross = iconButton('x', t('rs.js.sm.close'), () => a.leave(), 'close');
  const controls = el('div', 'xctl'); controls.append(full, cross); controls.hidden = !!a.inDesk;
  frame.top.append(name, words, msgwrap, load, stat, controls);
  const cat = 'cat-' + (Number(a.colour) % 10 || 0);
  frame.top.classList.add(cat); root.classList.add(cat, 'cat-line');

  // ---- the menus
  const panelOf = (id) => (id === 'clip' ? 'clip' : id === 'files' ? 'files' : '');
  const anythingOpen = () => pop.isOpen() || !!a.panel.current();
  function mark(id) {
    openId = id; if (inTitle) a.toDesk?.();
    for (const [key, b] of buttons) if (!panelOf(key)) b.setAttribute('aria-expanded', String(key === id));
    if (!id) for (const [key, b] of buttons) if (panelOf(key) && a.panel.current() !== panelOf(key)) b.setAttribute('aria-expanded', 'false');
  }
  const handlers = barHandlers(a, {
    numbersMode: () => mode, setNumbers, sample: () => a.info.sample(), panel: (id) => { pop.close(false); a.panel.open(id); }, redraw: () => menu?.refresh(),
  });
  function content(id) {
    menu = createMenu({ menu: id, kind: a.kind, h: handlers, t, num, close: () => pop.close() });
    return menu.node;
  }
  /** Opens the menu of a word (a second press closes it). */
  function show(id) {
    const b = buttons.get(id);
    if (!b) return;
    const panel = panelOf(id);
    if (panel) { pop.close(false); if (openId === id && a.panel.current() === panel) { a.panel.close(); mark(''); return; } a.panel.open(panel); mark(id); return; }
    if (openId === id && pop.isOpen()) { pop.close(); return; }
    a.panel.close();
    if (id === 'screen' || id === 'net') a.windows?.refresh();
    pop.open(anchorOf(b), content(id), { cls: 'mm', closed: () => { if (openId === id) { mark(''); menu = null; } } });
    mark(id);
  }
  /** Where a menu stands: under its word, or (in the desk's title bar) at the top of the frame under the desk's tool. */
  const anchorOf = (b) => (inTitle ? { x: deskX, y: root.getBoundingClientRect().top + 4 } : b);
  for (const [id, b] of buttons) b.addEventListener('click', () => show(id));
  for (const id of ['clip', 'files']) if (panelOf(id)) a.panel.anchor(panelOf(id), () => (inTitle ? { left: deskX, bottom: root.getBoundingClientRect().top + 4 } : buttons.get(id).getBoundingClientRect()), buttons.get(id));
  if (a.vault) a.panel.anchor('vault', () => (inTitle ? { left: deskX, bottom: root.getBoundingClientRect().top + 4 } : buttons.get('net').getBoundingClientRect()), buttons.get('net'));

  // ---- switching the machine
  async function switcher(anchor) {
    if (openId === 'switch' && pop.isOpen()) { pop.close(); return; }
    a.panel.close();
    const grid = el('div', 'xsw');
    pop.open(anchor, grid, { cls: 'mm', closed: () => { if (openId === 'switch') openId = ''; } });
    openId = 'switch';
    const r = await door('GET', '/api/remote/machines');
    const items = r.ok && Array.isArray(r.data.machines) ? r.data.machines : [{ id: a.id, name: a.name, kind: a.kind, colour: a.colour, label: a.label }];
    const tile = (m) => {
      const b = button(m.id === a.id ? 'on' : '', '', () => { pop.close(); if (m.id !== a.id) a.go(m); });
      const pic = el('span', 'xth');
      if (m.picture) { const img = el('img'); img.alt = ''; img.src = `/api/remote/picture/${encodeURIComponent(m.id)}?v=${Number(m.picture)}`; pic.append(img); } else pic.append(markOf(m.colour, m.label, m.kind, 44));
      const line = el('span', 'n'); if (m.picture) line.append(markOf(m.colour, m.label, m.kind, 24)); line.append(el('span', 'cut', m.name));
      b.append(pic, line); return b;
    };
    const all = button('all', '', () => { pop.close(); a.back(); }); all.append(sign('grid'), document.createTextNode(t('rs.js.sm.all')));
    grid.replaceChildren(...items.slice(0, 8).map(tile), all);
    place(grid.parentElement, anchor instanceof Element ? anchor.getBoundingClientRect() : { left: anchor.x, bottom: anchor.y });
  }

  // ---- the numbers, the marks on the words, and how the row fits
  let cut = 0;          // 0 long numbers, 1 short
  function setNumbers(v) { mode = v; saveNumbers(localStorage, v); paint(); fit(); }
  function paintNumbers() {
    const s = a.info.sample(), bad = s.level === 'bad';
    stat.className = 'xst ' + colour(s.level); const quiet = s.level === 'ok' || !s.level, turned = stat.hidden !== quiet; stat.hidden = quiet;          // the line is quiet while it is well (its numbers stand in "Connection"); a slow or lost one says so
    const text = bad ? t('rs.js.sm.lost') : linkNumbers(s, { short: cut > 0, terminal, t, num });
    stat.title = bad ? text : linkNumbers(s, { terminal, t, num });
    if (mode === 'signs' && !bad) {
      const bars = el('span', 'xsig ' + colour(s.level)), n = s.level === 'warn' ? 2 : 4;
      for (let i = 1; i <= 4; i++) bars.append(el('i', i <= n ? 'h' + i : 'h' + i + ' off'));
      stat.replaceChildren(bars);
    } else if (stat.textContent !== text || stat.firstElementChild) stat.textContent = text;
    return turned;
  }
  function paint() {
    const turned = paintNumbers(); paintLoad();
    if (turned) fit();          // the line's numbers came or went: the room is another one
    buttons.get('keys')?.classList.toggle('held', !!(a.keysTaken?.() || a.rows.sticky.any()));
    const sound = buttons.get('sound');
    if (sound) {
      const on = !!a.sound.on?.(), mic = !!a.sound.micOn?.();
      if (sound.dataset.on !== String(on)) { sound.dataset.on = String(on); sound.firstElementChild.replaceWith(sign(on ? 'vol' : 'voloff')); }
      let dot = sound.querySelector('.mi');
      if (mic && !dot) { dot = el('i', 'mi'); dot.title = t('rs.js.mic_on'); sound.append(dot); } else if (!mic) dot?.remove();
    }
    const bar = buttons.get('files')?.querySelector('.pc');
    if (bar) bar.style.setProperty('--v', String(Math.round((a.transfer?.()[0]?.share || 0) * 100)) + '%');
    menu?.tick();
    if (inTitle) a.toDesk?.();
  }
  /** What the desk's title bar shows of it while the row stands there (desk-feed.js barTools). */
  const barState = () => {
    const s = a.info.sample(), bad = s.level === 'bad';
    const { load: now, old } = a.info.load();
    return { open: openId, load: loadShort(now, t, num).map((x) => ({ ...x, tone: old ? '' : { amb: 'warn', red: 'bad' }[toneOf(x.percent)] || '' })), loadTitle: loadTitle(now, { t, num }).replaceAll('\n', ', '), numbers: bad ? t('rs.js.sm.lost') : mode === 'signs' ? '' : linkNumbers(s, { terminal, t, num }), tone: bad ? 'bad' : s.level === 'warn' ? 'warn' : '', keys: !!(a.keysTaken?.() || a.rows.sticky.any()), mic: !!a.sound.micOn?.(), sound: a.sound.on ? !!a.sound.on() : undefined, part: a.transfer?.()[0]?.share || 0 };
  };
  const over = () => frame.top.scrollWidth > frame.top.clientWidth + 1;
  function fit() {
    if (inTitle) return;
    cut = frame.top.clientWidth < 900 ? 1 : 0; frame.top.classList.remove('no-names', 'under', 'no-disk', 'no-ram', 'signs', 'tight', 'no-meter', 'no-title', 'said');
    paintNumbers();
    fitRow(over, (s) => frame.top.classList.add(s), (s) => frame.top.classList.remove(s));
    // a message that would be cut takes the place of the load while it stands; the menus never move for it
    if ([...frame.msg.node.children].some((x) => x.scrollWidth > x.clientWidth + 1)) frame.top.classList.add('said');
  }
  const watch = typeof ResizeObserver === 'function' ? new ResizeObserver(() => fit()) : null;
  watch?.observe(frame.top);
  const saying = typeof MutationObserver === 'function' ? new MutationObserver(() => fit()) : null;
  saying?.observe(frame.msg.node, { childList: true });
  const timer = setInterval(paint, 1000);
  signal.addEventListener('abort', () => { watch?.disconnect(); saying?.disconnect(); clearInterval(timer); });
  a.rows.onPaint = () => { paint(); menu?.refresh(); };
  paint(); fit();

  // the programs of the machine stand in the menu "Connection" and, in JulOS, in the taskbar; there is no row below the picture (the approved drawing)
  frame.bot.hidden = true;
  function renderWindows() { if (openId === 'net' || openId === 'screen') menu?.refresh(); }

  return {
    /** A menu or a panel of the bar is open (Escape belongs to it, not to the machine). */
    pop: { isOpen: () => anythingOpen(), close: () => pop.close() },
    renderWindows, showMenu: show,
    /** A new reading of the machine's load. */
    paintLoad() { paintLoad(); if (inTitle) a.toDesk?.(); },
    barState,
    /** The parts changed (a setting, a new connection): the marks and the open menu follow. */
    refresh() { paint(); menu?.refresh(); },
    /** The microphone went on or off: its red dot at once, not with the next second. */
    setMicLive() { paint(); },
    setDeskFed() {},
    /** The bar stands in the desk's title bar (on) or here (off). While it is there the row is gone; a press of the desk's tool <id> at <x> px opens that menu at the top of the frame, under the tool. */
    setInTitle(on) {
      inTitle = !!on;
      frame.top.classList.toggle('rs-intitle', inTitle); controls.hidden = inTitle || !!a.inDesk; pop.close(false);
      if (!inTitle) fit();
      frame.syncBand?.();
    },
    openTool(id, x) {
      deskX = Math.max(4, Math.min(Math.round(x), innerWidth - 300));
      if (id === 'session') { switcher({ x: deskX, y: root.getBoundingClientRect().top + 4 }); return true; }
      if (id.startsWith('load')) { showLoad({ x: deskX, y: root.getBoundingClientRect().top + 4 }); return true; }
      if (id === 'numbers') id = 'net';
      if (!buttons.has(id)) return false;
      show(id);
      return true;
    },
  };
}
