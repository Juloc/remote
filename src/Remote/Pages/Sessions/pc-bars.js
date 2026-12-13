/* =====================================================================
 * The bands of a computer (docs/PLAN-SESSION-UI.md, Version 3, decision 22): the top row of 34 px as in JulOS 0.37 - the connection menu, Keys, Combos, View, Windows (a picture with an agent), Sound (RDP), the clipboard, the message line and the info - and
 * the taskbar below the picture (centred program icons, a line under a running one, a longer line under the active one, a count for several windows, the window titles on hover, "+" for the program list). What the menus hold is described in
 * pc-menus.js and session-parts.js; this file draws them from the kit's classes. Every text comes from the caller (t) and everything the machine reports is set with textContent or as the src of an image (SEC-05).
 * A menu closes on a pick and on Escape; nothing stays over the picture.
 * ===================================================================== */
import { el } from './session-core.js';
import { icon } from './sicons.js';
import { appChoices, windowsSignature } from './remote-apps.js';
import { programButton } from './program-button.js';
import { bandMenus, connectionMenuKeys, keysMenuKeys } from './session-parts.js';
import { actionItems, actionMenuItems } from './action-list.js';
import { viewItems, soundItems, comboMenuItems, windowsItems } from './pc-menus.js';

/** A menu or list that opens under/over an anchor, one at a time; a tap outside, Escape or a choice closes it. `signal` ends its listeners on the document (the bands were built again). */
export function createPopups(signal) {
  let open = null;       // { node, anchor }
  const close = () => { if (!open) return; open.node.hidden = true; open.anchor.setAttribute('aria-expanded', 'false'); open = null; };
  document.addEventListener('pointerdown', (e) => { if (open && !open.node.contains(e.target) && !open.anchor.contains(e.target)) close(); }, { capture: true, signal });
  document.addEventListener('keydown', (e) => { if (open && e.key === 'Escape') { e.preventDefault(); close(); } }, { signal });
  return {
    close, isOpen: () => !!open, has: (node) => !!open && open.node === node,
    toggle(node, anchor) { const was = open && open.node === node; close(); if (was) return false; node.hidden = false; anchor.setAttribute('aria-expanded', 'true'); open = { node, anchor }; return true; },
    show(node, anchor) { close(); node.hidden = false; anchor.setAttribute('aria-expanded', 'true'); open = { node, anchor }; },
  };
}

const noFocus = (b) => b.addEventListener('pointerdown', (e) => e.preventDefault());
const menuItem = (it, close) => {
  if (it.sep) return el('div', 'menu-sep');
  if (it.head) return el('div', 'menu-label', it.head);
  const b = el('button', 'menu-item' + (it.danger ? ' danger' : '')); b.type = 'button'; b.setAttribute('role', 'menuitem');
  if (it.icon) b.append(icon(it.icon));
  b.append(el('span', '', it.label));
  if (it.checked !== undefined) b.setAttribute('aria-checked', String(!!it.checked));
  if (it.disabled) b.disabled = true;
  const trail = it.value !== undefined ? it.value : it.trail;
  if (trail !== undefined && trail !== null) b.append(trail instanceof Node ? trail : el('span', 'menu-value', String(trail)));
  noFocus(b);
  b.addEventListener('click', () => { if (!it.keep) close(); it.run(); });
  return b;
};

/**
 * @param {object} frame  buildSessionFrame()
 * @param {object} a      { t, kind ('rdp'|'vnc'|'ssh'), machine, info, name, vault, reconnect, fullscreen, back, end, openUrl? (terminal), rows (KeyRows: the hold keys, the combinations, the editor),
 *                          view: { zoom: {percent(), fixed(), step, set, fit}, rows(): setting rows, perf: {on, toggle}, font: {smaller, larger, reset, search} }, sound: { rows() }, windows: { state(), refresh(), setMode, loadApps, launch, activate },
 *                          clip: {toggle}, taskbar: {click(g, anchor), launch(app), loadApps, list(g)} }
 */
export function buildComputerBars(frame, a) {
  const t = a.t, pop = createPopups(frame.bandSignal);
  const menus = bandMenus({ kind: a.kind, machine: a.machine });
  const ibtn = (name, label, extra) => { const b = el('button', 'btn ibtn'); b.type = 'button'; b.title = label; b.setAttribute('aria-label', label); b.append(icon(name)); noFocus(b); if (extra) extra(b); return b; };
  const sep = () => el('span', 'vsep');

  /**
   * One menu of the band: a button (label and a small arrow) and the list under it. build() gives the items when it opens; "choice" and "lazy" items replace the list by their choices (the first row leads back), a pick closes it.
   * custom() gives nodes that are put in as they are (the keys panel).
   */
  function dropdown({ label, build, custom, cls = '', before = null, start = null }) {
    const wrap = el('span', 'menu-wrap ' + cls), btn = el('button', 'btn mbtn'); btn.type = 'button'; btn.setAttribute('aria-haspopup', 'menu'); btn.setAttribute('aria-expanded', 'false');
    if (before) btn.append(before);
    btn.append(el('span', 'mlabel', label), icon('down'));
    const menu = el('div', 'menu'); menu.hidden = true; menu.setAttribute('role', 'menu');
    const draw = (items) => menu.replaceChildren(...items.map((it) => {
      if (it.zoom) return zoomRow(it.zoom);
      if (it.choice || it.lazy) {
        const open = async () => {
          const list = it.choice ? it.choice.items : await it.lazy();
          draw([{ label: '‹ ' + (it.choice ? it.choice.title : it.label), keep: true, run: home }, ...list]);
        };
        return menuItem({ ...it, keep: true, run: open }, pop.close);
      }
      return menuItem(it, pop.close);
    }));
    const home = () => draw(build());
    noFocus(btn);
    const fill = () => { if (custom) menu.replaceChildren(...custom()); else home(); };
    let touched = false;
    menu.addEventListener('pointerdown', () => { touched = true; }, true);
    btn.addEventListener('click', async () => {
      if (pop.has(menu)) { pop.close(); return; }          // an open menu closes at once, whatever a refresh is doing
      touched = false; fill(); pop.toggle(menu, btn);       // and a closed one opens at once with what it knows
      if (!start) return;
      await start();                                        // then the fresh values are drawn, unless the menu was closed or the person already works in it
      if (pop.has(menu) && !touched) fill();
    });
    wrap.append(btn, menu);
    return { wrap, btn, menu };
  }
  const zoomRow = (z) => {
    const box = el('div', 'zoombox'), row = el('div', 'zoomrow'), pre = el('div', 'zpresets');
    const mk = (cls, text, ic, run, dis, label) => { const b = el('button', 'btn sm ' + cls, ic ? '' : text); b.type = 'button'; if (ic) { b.append(icon(ic)); b.setAttribute('aria-label', label); } b.disabled = !!dis; noFocus(b); b.addEventListener('click', () => { pop.close(); run(); }); return b; };
    row.append(mk('zstep', '', 'zoom-out', () => z.step('out'), z.stepsDisabled, t('rs.js.zoom_out')), el('output', 'zval', z.fixed ? '–' : z.percent + ' %'), mk('zstep', '', 'zoom-in', () => z.step('in'), z.stepsDisabled, t('rs.js.zoom_in')));
    for (const p of z.presets) { const b = mk('zpre', p.pct + ' %', null, () => z.set(p.pct), p.disabled); b.setAttribute('aria-pressed', String(p.checked)); pre.append(b); }
    box.append(row, pre); if (z.fixed) box.append(el('p', 'zhint', t('rs.js.zoom_fixed')));
    return box;
  };

  // the connection: dot, name, menu
  const conn = dropdown({
    label: a.name, before: a.info.dot, cls: 'conn',
    build: () => {
      const has = Object.fromEntries(connectionMenuKeys({ kind: a.kind, vault: !!a.vault, inDesk: !!a.inDesk, own: !!a.own }).map((k) => [k, true]));
      return [
        has.reconnect && { label: t('rs.js.reconnect'), icon: 'refresh', run: a.reconnect },
        has.fullscreen && { label: t('rs.js.fullscreen'), icon: 'monitor', run: a.fullscreen },
        has.diagAudio && { label: t('rs.js.diag_audio'), icon: 'volume', run: a.diag.audio },
        has.diagClip && { label: t('rs.js.diag_clip'), icon: 'clip', run: a.diag.clip },
        has.popout && { label: t('rs.js.popout'), icon: 'monitor', run: a.popOut },
        has.pinback && { label: t('rs.js.pinback'), icon: 'logout', run: a.pinBack },
        has.extra && { label: t('rs.js.extra'), icon: 'plus', run: a.extra },
        has.openUrl && { label: t('term.openUrl'), icon: 'globe', run: a.openUrl },
        { sep: true },
        ...actionMenuItems({ t, actions: actionItems(a.rows.rows, { kind: a.rows.o.kind, connId: a.rows.o.connId }), label: (d) => a.rows.labelOf(d), press: (d) => a.rows.run(d), add: () => a.rows.newCombo(), edit: (ri, i) => a.rows.edit(ri, i) }),
        { sep: true },
        has.vault && { label: t('rs.js.vault_pw'), icon: 'key', run: a.vault },
        has.back && { label: t('rs.js.back'), icon: 'logout', run: a.back },
        has.disconnect && { label: t('rs.js.disconnect'), icon: 'logout', danger: true, run: a.end },
      ].filter(Boolean);
    },
  });
  conn.btn.classList.replace('mbtn', 'cbtn'); conn.btn.querySelector('.mlabel').className = 'cname';

  // Keys: the keys of the kind, the hold keys with their state, the arrows, the F keys
  const holdBtns = [];
  const HOLD_NAME = { ctrl: 'Ctrl', alt: 'Alt', shift: 'Shift', super: 'Win' };
  const keys = dropdown({
    label: t('rs.js.keys'),
    custom: () => {
      const k = keysMenuKeys({ kind: a.kind }), panel = el('div', 'kpanel'), holds = el('div', 'kpanel holds'), nav = el('div', 'kpanel'), fk = el('div', 'fkeys');
      const press = (label, chord, box) => { const b = el('button', 'btn sm', label); b.type = 'button'; noFocus(b); b.addEventListener('click', () => { pop.close(); a.rows.run({ type: 'chord', value: chord }); }); box.append(b); };
      for (const [l, c] of k.keys) press(l, c, panel);
      for (const [l, c] of k.nav) press(l, c, nav);
      for (const [l, c] of k.fkeys) press(l, c, fk);
      holdBtns.length = 0;
      for (const m of k.holds) {
        const b = el('button', 'btn sm hold'); b.type = 'button'; b.dataset.mod = m; noFocus(b);
        b.addEventListener('click', () => { a.rows.run({ type: 'mod', value: m }); paintHolds(); });          // a hold key keeps the menu open: a second quick tap locks it
        holds.append(b); holdBtns.push(b);
      }
      paintHolds();
      return [el('div', 'menu-label', t('rs.js.keys')), panel, el('div', 'menu-label', t('rs.js.hold_label')), holds, el('div', 'menu-sep'), nav, el('div', 'menu-sep'), fk];
    },
  });
  keys.menu.classList.add('kmenu');
  function paintHolds() {
    for (const b of holdBtns) {
      const st = a.rows.sticky.get(b.dataset.mod);
      b.className = 'btn sm hold' + (st === 'lock' ? ' lock' : st === 'once' ? ' once' : ''); b.setAttribute('aria-pressed', String(st !== 'off'));
      b.replaceChildren(document.createTextNode(HOLD_NAME[b.dataset.mod] || b.dataset.mod), ...(st === 'off' ? [] : [el('small', '', t(st === 'lock' ? 'rs.js.hold_locked' : 'rs.js.hold_once'))]));
    }
    keys.btn.classList.toggle('held', a.rows.sticky.any());
  }
  a.rows.onPaint = paintHolds;

  // Combos: the saved ones of the phone's key store, New, Edit, Reset
  const combos = dropdown({
    label: t('rs.js.combos'),
    build: () => comboMenuItems({ t, combos: a.rows.combos(), label: (d) => a.rows.labelOf(d), press: (d) => a.rows.run(d), add: () => a.rows.newCombo(), edit: (ri, i) => a.rows.edit(ri, i), reset: () => a.rows.resetAll() }),
  });

  // View, Windows, Sound
  const view = dropdown({
    label: t('rs.js.view'),
    build: () => viewItems({ kind: a.kind, t, zoom: a.kind === 'ssh' ? null : { percent: a.view.zoom.percent(), fixed: a.view.zoom.fixed(), step: a.view.zoom.step, set: a.view.zoom.set, fit: a.view.zoom.fit }, rows: a.view.rows ? a.view.rows() : [], perf: a.view.perf, font: a.view.font, edit: a.view.edit, layout: a.view.layout }),
  });
  const windows = menus.includes('windows') ? dropdown({
    label: t('rs.js.m_windows'), cls: 'right', start: () => Promise.race([a.windows.refresh(), new Promise((r) => setTimeout(r, 700))]),
    build: () => windowsItems({ t, state: a.windows.state(), setMode: a.windows.setMode, loadApps: a.windows.loadApps, launch: a.windows.launch, activate: a.windows.activate }),
  }) : null;
  const sound = menus.includes('sound') ? dropdown({ label: t('rs.js.sound'), cls: 'right', build: () => soundItems({ t, rows: a.sound.rows() }) }) : null;

  const clBtn = ibtn('clip', t('rs.js.clipboard'), (b) => { b.dataset.sheetToggle = '1'; b.setAttribute('aria-expanded', 'false'); });
  clBtn.addEventListener('click', () => { pop.close(); a.clip.toggle(clBtn); });

  const msgwrap = el('div', 'msgwrap'); msgwrap.append(frame.msg.node);
  const vaultAnchor = el('button', 'vault-anchor'); vaultAnchor.type = 'button'; vaultAnchor.tabIndex = -1; vaultAnchor.setAttribute('aria-hidden', 'true');
  frame.top.append(conn.wrap, sep(), keys.wrap, combos.wrap, view.wrap, ...(windows ? [windows.wrap] : []), ...(sound ? [sound.wrap] : []), sep(), clBtn, msgwrap, a.info.node, a.info.bars, vaultAnchor);

  // the taskbar
  const bar = el('div', 'taskbar'); frame.bot.append(bar);
  let sig = '';
  const tbtn = (g) => {
    const w = el('span', 'tb-wrap'), b = programButton(g, 'tbtn', 80);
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
    const s = available ? windowsSignature(groups) : '';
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
      const list = appChoices(apps);
      showList(addW, add, list.length ? list.map((p) => ({ label: p.label, run: () => a.taskbar.launch(p.id) })) : [{ label: t('rs.js.wb_none'), disabled: true, run: () => {} }]);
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
    /** Nothing to refresh by the second: the menus read their values when they open. */
    refresh() {},
    setClipOpen(on) { clBtn.setAttribute('aria-expanded', String(!!on)); },
    clipAnchor: clBtn,
  };
}
