/* =====================================================================
 * The bands of a computer (docs/PLAN-SESSION-UI.md, Version 2): the top row of 34 px (the connection menu, icon buttons with a tooltip, the message line, the info) and the taskbar below the picture (centred program icons, a line under a
 * running one, a longer line under the active one, a count for several windows, the window titles on hover, "+" for the program list). Built from the kit's classes like docs/mockups/session-ui.html; every text comes from the caller (t) and
 * everything the machine reports is set with textContent or as the src of an image (SEC-05).
 * ===================================================================== */
import { el } from './session-core.js';
import { icon } from './sicons.js';
import { iconSrc, chipLetter } from './remote-apps.js';

const KEYS = [['rs.js.cad', 'ctrl+alt+delete'], ['Win', 'win'], ['Esc', 'esc'], ['Tab', 'tab'], ['Alt+Tab', 'alt+tab'], ['rs.js.keyrows.l_ctrl_c', 'ctrl+c'], ['rs.js.keyrows.l_ctrl_v', 'ctrl+v']];

/** A menu or list that opens under/over an anchor, one at a time; a tap outside, Escape or a choice closes it. */
export function createPopups() {
  let open = null;       // { node, anchor }
  const close = () => { if (!open) return; open.node.hidden = true; open.anchor.setAttribute('aria-expanded', 'false'); open = null; };
  document.addEventListener('pointerdown', (e) => { if (open && !open.node.contains(e.target) && !open.anchor.contains(e.target)) close(); }, true);
  document.addEventListener('keydown', (e) => { if (open && e.key === 'Escape') { e.preventDefault(); close(); } });
  return {
    close, isOpen: () => !!open,
    toggle(node, anchor) { const was = open && open.node === node; close(); if (was) return false; node.hidden = false; anchor.setAttribute('aria-expanded', 'true'); open = { node, anchor }; return true; },
    show(node, anchor) { close(); node.hidden = false; anchor.setAttribute('aria-expanded', 'true'); open = { node, anchor }; },
  };
}

const menuItem = (it, close) => {
  if (it.sep) return el('div', 'menu-sep');
  if (it.head) return el('div', 'menu-label', it.head);
  const b = el('button', 'menu-item' + (it.danger ? ' danger' : '')); b.type = 'button'; b.setAttribute('role', 'menuitem');
  if (it.icon) b.append(icon(it.icon));
  b.append(el('span', '', it.label));
  if (it.checked !== undefined) b.setAttribute('aria-checked', String(!!it.checked));
  if (it.disabled) b.disabled = true;
  if (it.trail) b.append(it.trail);
  b.addEventListener('pointerdown', (e) => e.preventDefault());
  b.addEventListener('click', () => { close(); it.run(); });
  return b;
};

/**
 * @param {object} frame  buildSessionFrame()
 * @param {object} a      { t, info, name, vault, reconnect, fullscreen, end, chord, zoom: {step, fit, percent}, sound: {toggle, on}, clip: {toggle}, taskbar: {click(g, anchor), launch(app), loadApps, list(g)},
 *                          parts?: { keys, zoom, sound } (all true; a terminal passes false and has no keys panel, no picture zoom and no sound), extra?: [{ label, icon, run }] (rows of the menu after "Full screen") }
 */
export function buildComputerBars(frame, a) {
  const t = a.t, pop = createPopups();
  const parts = { keys: true, zoom: true, sound: true, ...(a.parts || {}) };
  const wrap = (cls = '') => el('span', 'menu-wrap ' + cls);
  const ibtn = (name, label, extra) => { const b = el('button', 'btn ibtn'); b.type = 'button'; b.title = label; b.setAttribute('aria-label', label); b.append(icon(name)); b.addEventListener('pointerdown', (e) => e.preventDefault()); if (extra) extra(b); return b; };
  const sep = () => el('span', 'vsep');

  // the connection: dot, name, menu
  const cWrap = wrap(), cBtn = el('button', 'btn cbtn'); cBtn.type = 'button'; cBtn.setAttribute('aria-haspopup', 'menu'); cBtn.setAttribute('aria-expanded', 'false');
  cBtn.append(a.info.dot, el('b', '', a.name), icon('down'));
  const cMenu = el('div', 'menu'); cMenu.hidden = true; cMenu.setAttribute('role', 'menu');
  const fillConn = () => {
    const rows = a.settings ? a.settings.rows() : [];
    const setRows = rows.map((r) => (r.kind === 'switch'
      ? { label: r.label, trail: el('span', 'menu-value', t(r.on() ? 'rs.js.set_on' : 'rs.js.set_off')), checked: !!r.on(), run: r.toggle }
      : { label: r.label, trail: el('span', 'menu-value', r.value), keep: true, run: () => fillChoice(r) }));
    cMenu.replaceChildren(...[
      { label: t('rs.js.reconnect'), icon: 'refresh', run: a.reconnect },
      { label: t('rs.js.fullscreen'), icon: 'monitor', run: a.fullscreen, checked: undefined },
      ...(a.extra || []),
      ...setRows,
      ...(a.vault ? [{ label: t('rs.js.vault_pw'), icon: 'key', run: a.vault }] : []),
      { label: t('rs.js.disconnect'), icon: 'logout', danger: true, run: a.end },
    ].map((it) => menuItem(it, it.keep ? () => {} : pop.close)));
  };
  /** A setting with a few values: the menu shows the values (the first row leads back), a choice closes it. */
  const fillChoice = (r) => cMenu.replaceChildren(...[
    { label: '\u2039 ' + r.label, run: fillConn, keep: true },
    ...r.items.map((it) => ({ label: it.label, checked: it.checked, run: it.run })),
  ].map((it) => menuItem(it, it.keep ? () => {} : pop.close)));
  cBtn.addEventListener('pointerdown', (e) => e.preventDefault());
  cBtn.addEventListener('click', () => { fillConn(); pop.toggle(cMenu, cBtn); });
  cWrap.append(cBtn, cMenu);

  // the keys panel
  const kWrap = wrap(), kBtn = ibtn('keyboard', t('rs.js.keys'));
  kBtn.setAttribute('aria-haspopup', 'menu'); kBtn.setAttribute('aria-expanded', 'false');
  const kMenu = el('div', 'menu kmenu'); kMenu.hidden = true;
  const kpanel = el('div', 'kpanel'), fkeys = el('div', 'fkeys');
  const kb = (label, chord) => { const b = el('button', 'btn sm', label); b.type = 'button'; b.addEventListener('pointerdown', (e) => e.preventDefault()); b.addEventListener('click', () => { a.chord(chord); }); return b; };
  for (const [l, c] of KEYS) kpanel.append(kb(l.startsWith('rs.') ? t(l) : l, c));
  for (let i = 1; i <= 12; i++) fkeys.append(kb('F' + i, 'f' + i));
  kMenu.append(el('div', 'menu-label', t('rs.js.keys')), kpanel, el('div', 'menu-sep'), fkeys);
  kBtn.addEventListener('click', () => pop.toggle(kMenu, kBtn));
  kWrap.append(kBtn, kMenu);

  // zoom, sound, clipboard
  const zOut = ibtn('zoom-out', t('rs.js.zoom_out')), zIn = ibtn('zoom-in', t('rs.js.zoom_in'));
  const zBtn = el('button', 'btn zbtn'); zBtn.type = 'button'; zBtn.title = t('rs.js.zoom_fit'); zBtn.setAttribute('aria-label', t('rs.js.zoom_fit')); zBtn.addEventListener('pointerdown', (e) => e.preventDefault());
  zOut.addEventListener('click', () => a.zoom.step('out')); zIn.addEventListener('click', () => a.zoom.step('in')); zBtn.addEventListener('click', () => a.zoom.fit());
  const sBtn = ibtn('volume', t('rs.js.sound')); sBtn.addEventListener('click', () => a.sound.toggle());
  const clBtn = ibtn('clip', t('rs.js.clipboard'), (b) => { b.dataset.sheetToggle = '1'; b.setAttribute('aria-expanded', 'false'); });
  clBtn.addEventListener('click', () => { pop.close(); a.clip.toggle(clBtn); });

  const msgwrap = el('div', 'msgwrap'); msgwrap.append(frame.msg.node);
  const vaultAnchor = el('button', 'vault-anchor'); vaultAnchor.type = 'button'; vaultAnchor.tabIndex = -1; vaultAnchor.setAttribute('aria-hidden', 'true');
  const lead = [cWrap, sep()];
  if (parts.keys) lead.push(kWrap, sep());
  if (parts.zoom) lead.push(zOut, zBtn, zIn, sep());
  if (parts.sound) lead.push(sBtn);
  frame.top.append(...lead, clBtn, msgwrap, a.info.node, a.info.bars, vaultAnchor);

  // the taskbar
  const bar = el('div', 'taskbar'); frame.bot.append(bar);
  let sig = '';
  const tbtn = (g) => {
    const w = el('span', 'tb-wrap'), b = el('button', 'tbtn' + (g.active ? ' on' : '') + (g.windows.length && g.windows.every((x) => x.minimized) ? ' dim' : '')); b.type = 'button'; b.setAttribute('aria-label', String(g.name).slice(0, 80));
    const src = iconSrc(g.icon);
    if (src) { const img = el('img'); img.alt = ''; img.src = src; b.append(img); } else { b.classList.add('letter'); b.append(el('span', 'ltr', chipLetter(g))); }
    if (g.windows.length > 1) b.append(el('span', 'cnt', String(g.windows.length)));
    if (g.windows.length) b.append(el('i', 'run'));
    const tip = el('div', 'tip menu'); tip.append(el('b', '', String(g.name).slice(0, 80)));
    if (g.windows.length) for (const x of g.windows.slice(0, 8)) tip.append(el('span', '', String(x.title || g.name).slice(0, 80)));
    b.addEventListener('pointerdown', (e) => e.preventDefault());
    b.addEventListener('click', () => { pop.close(); a.taskbar.click(g, w); });
    w.append(b, tip); return w;
  };
  /** Draws the groups ([{ key, name, icon, windows, active }]) or nothing (no agent: no bar). */
  function renderWindows(groups, st) {
    const available = !!(st && st.available);
    frame.bot.hidden = !available;
    const s = available ? groups.map((g) => [g.key, g.name, g.active ? 1 : 0, g.windows.map((x) => [x.id, x.minimized ? 1 : 0, x.title].join(':')).join(','), (g.icon || '').length].join('|')).join('||') : '';
    if (s === sig) return;
    sig = s; pop.close();
    bar.replaceChildren();
    if (!available) return;
    for (const g of groups) bar.append(tbtn(g));
    bar.append(sep());
    const addW = el('span', 'tb-wrap'), add = el('button', 'tbtn'); add.type = 'button'; add.title = t('rs.js.wb_add'); add.setAttribute('aria-label', t('rs.js.wb_add')); add.append(icon('plus'));
    add.addEventListener('pointerdown', (e) => e.preventDefault());
    add.addEventListener('click', async () => {
      const apps = await a.taskbar.loadApps();
      const list = [...apps].sort((x, y) => x.name.localeCompare(y.name)).slice(0, 80);
      showList(addW, add, list.length ? list.map((p) => ({ label: p.name.slice(0, 60), run: () => a.taskbar.launch(p.id) })) : [{ label: t('rs.js.wb_none'), disabled: true, run: () => {} }]);
    });
    addW.append(add); bar.append(addW);
  }
  /** A list over a taskbar icon (the windows of a program, the programs of the machine). */
  function showList(anchorWrap, anchorBtn, items, head) {
    anchorWrap.querySelector('.tbpop')?.remove();
    const m = el('div', 'menu tbpop'); m.setAttribute('role', 'menu');
    if (head) m.append(el('div', 'menu-label', head));
    for (const it of items) m.append(menuItem(it, pop.close));
    anchorWrap.append(m); pop.show(m, anchorBtn);
  }
  return {
    pop, vaultAnchor, renderWindows, showList,
    /** The state of the buttons: percent of the zoom, sound on/off, the dot. */
    refresh({ percent, soundOn, soundOk }) {
      if (!parts.zoom || !parts.sound) return;
      if (zBtn.textContent !== percent + ' %') zBtn.textContent = percent + ' %';
      sBtn.setAttribute('aria-pressed', String(!!soundOn)); sBtn.title = sBtn.ariaLabel = soundOn ? t('rs.js.sound_off') : t('rs.js.sound_on'); sBtn.disabled = soundOk === false;
    },
    setClipOpen(on) { clBtn.setAttribute('aria-expanded', String(!!on)); },
    clipAnchor: clBtn,
  };
}
