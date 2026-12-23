/* =====================================================================
 * The bands of a computer (docs/PLAN-SESSION-UI.md, Version 3, decision 22): the top row of 34 px as in JulOS 0.37 - the connection menu, Keys, Combos, View, Windows (a picture with an agent), Sound (RDP), the clipboard, the message line and the info - and
 * the taskbar below the picture (centred program icons, a line under a running one, a longer line under the active one, a count for several windows, the window titles on hover, "+" for the program list). What the menus hold is described in
 * pc-menus.js and session-parts.js; this file draws them from the kit's classes. Every text comes from the caller (t) and everything the machine reports is set with textContent or as the src of an image (SEC-05).
 * A menu closes on a pick and on Escape; nothing stays over the picture.
 * ===================================================================== */
import { el } from './session-core.js';
import { icon } from './sicons.js';
import { appChoices } from './remote-apps.js';
import { createProgramBar } from './bar-programs.js';
import { bandMenus, connectionMenuKeys, keysMenuKeys, zoomState } from './session-parts.js';
import { actionItems, actionMenuItems } from './action-list.js';
import { viewItems, soundItems, comboMenuItems, windowsItems, rowItem } from './pc-menus.js';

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
 *                          keyOuts(): the switches of the ways out (keys-grab.js),
 *                          panel (side-panel.js: the buttons of the clipboard, the files (terminal) and the vault bind to it), taskbar: of agent-bar.js (click, activate, close, minimise, closeAll, minimiseAll, launch, loadApps, togglePin, movePin; drawn by bar-programs.js) }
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
  function dropdown({ label, build, custom, cls = '', before = null, start = null, lead = null, chevron = true, iconOnly = false }) {
    const wrap = el('span', 'menu-wrap ' + cls), btn = el('button', iconOnly ? 'btn ibtn' : 'btn mbtn'); btn.type = 'button'; btn.setAttribute('aria-haspopup', 'menu'); btn.setAttribute('aria-expanded', 'false');
    if (lead) btn.append(icon(lead));
    if (before) btn.append(before);
    if (iconOnly) { btn.title = label; btn.setAttribute('aria-label', label); } else btn.append(el('span', 'mlabel', label));
    if (chevron && !iconOnly) btn.append(icon('down'));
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

  // ---- the one bar (the owner's reference of 18 Dec, DECISIONS 32): the remote icon (only outside the desk: there the title bar has it), the session pill with its dot, name and arrow,
  // the message line, then "Fenster N", "Tasten", "Ansicht", the clipboard, the sound and more. In a desk that takes it, the same tools stand in the window's title bar (desk-link.js) and these menus open under them.
  const ricon = el('span', 'rs-ricon');
  const fav = document.querySelector('link[rel~="icon"]');
  if (fav && fav.getAttribute('href')) { const img = el('img'); img.alt = ''; img.src = fav.getAttribute('href'); img.draggable = false; ricon.append(img); }
  ricon.hidden = !!a.inDesk;

  // the session pill: the open sessions of this browser (session-peers.js), this one ticked; a tap on another brings its window; and "End session"
  const conn = dropdown({
    label: a.name, before: a.info.dot, cls: 'conn',
    start: a.sessions ? () => a.sessions.ask() : null,
    build: () => [
      { head: t('rs.js.sessions') },
      ...(a.sessions ? a.sessions.list() : [{ name: a.name, self: true }]).map((s) => ({ label: s.name, icon: (s.href || '').includes('/terminal') || (s.self && a.kind === 'ssh') ? 'terminal' : 'monitor', checked: !!s.self, run: () => { if (!s.self && a.sessions) a.sessions.open(s); } })),
      { sep: true },
      { label: t('rs.js.session_end'), icon: 'logout', danger: true, run: a.end },
    ],
  });
  conn.btn.classList.replace('mbtn', 'cbtn'); conn.btn.querySelector('.mlabel').className = 'cname';

  // Windows: the windows of the machine (needs an agent), the active one ticked, a minimised one says so; a tap brings it to the front. Its mode and "Start a program" stay below.
  const windows = menus.includes('windows') ? dropdown({
    label: t('rs.js.m_windows'), lead: 'grid', chevron: false, cls: 'right rs-wins', start: () => Promise.race([a.windows.refresh(), new Promise((r) => setTimeout(r, 700))]),
    build: () => {
      const s = a.windows.state();
      if (!s || !s.available) return [{ label: t('rs.js.win_no_agent'), disabled: true, run: () => {} }];
      const rest = windowsItems({ t, state: s, setMode: a.windows.setMode, loadApps: a.windows.loadApps, launch: a.windows.launch, activate: a.windows.activate });
      return [
        { head: s.windows.length ? t('rs.js.win_open') : t('rs.js.win_none') },
        ...s.windows.slice(0, 20).map((w) => ({ label: String(w.title || w.app || '?').slice(0, 60) + (w.minimized ? ' · ' + t('rs.js.win_min') : ''), checked: !!w.active && !w.minimized, run: () => a.windows.activate(w) })),
        { sep: true },
        ...rest.slice(0, 2),
      ];
    },
  }) : null;
  const winCount = el('b', 'mcount', '');
  if (windows) { windows.btn.append(winCount); windows.wrap.hidden = true; }
  const paintWindows = (st) => {
    if (!windows) return;
    const on = !!(st && st.available);
    windows.wrap.hidden = !on;
    winCount.textContent = on ? String(st.windows.length) : '';
  };

  // Keys: "To the remote PC" (the combinations of the kind, then the saved ones), and "More keys" (hold keys, arrows, F keys, the editor of combinations)
  const holdBtns = [];
  const HOLD_NAME = { ctrl: 'Ctrl', alt: 'Alt', shift: 'Shift', super: 'Win' };
  const row = (it) => menuItem(it, pop.close);
  const keysHome = () => [
      el('div', 'menu-label', t('rs.js.to_remote')),
      ...keysMenuKeys({ kind: a.kind }).rows.map(([key, chord]) => row({ label: t(key), icon: 'keyboard', run: () => a.rows.run({ type: 'chord', value: chord }) })),
      ...a.rows.combos().map(({ def }) => row({ label: a.rows.labelOf(def), icon: 'keyboard', run: () => a.rows.run(def) })),
      el('div', 'menu-sep'),
      row({ label: t('rs.js.more_keys'), icon: 'more', keep: true, run: () => keys.menu.replaceChildren(...moreKeys()) }),
      ...(a.keyOuts ? [row({ label: t('rs.js.out_head'), icon: 'logout', keep: true, run: () => keys.menu.replaceChildren(...keyOuts()) })] : []),
  ];
  /** How the keys come back to the browser (keys-grab.js): each way on or off. */
  const keyOuts = () => [row({ label: '‹ ' + t('rs.js.keys'), keep: true, run: () => keys.menu.replaceChildren(...keysHome()) }), el('div', 'menu-label', t('rs.js.out_head')), ...a.keyOuts().map((r) => row(rowItem(r, t)))];
  const keys = dropdown({ label: t('rs.js.keys'), lead: 'keyboard', chevron: false, cls: 'right', custom: keysHome });
  keys.menu.classList.add('kmenu');
  const moreKeys = () => {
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
    const combos = comboMenuItems({ t, combos: a.rows.combos(), label: (d) => a.rows.labelOf(d), press: (d) => a.rows.run(d), add: () => a.rows.newCombo(), edit: (ri, i) => a.rows.edit(ri, i), reset: () => a.rows.resetAll() });
    return [row({ label: '‹ ' + t('rs.js.keys'), keep: true, run: () => keys.menu.replaceChildren(...keysHome()) }), panel, el('div', 'menu-label', t('rs.js.hold_label')), holds, el('div', 'menu-sep'), nav, el('div', 'menu-sep'), fk, el('div', 'menu-sep'),
      ...combos.filter((it) => it.icon && !it.choice).map(row)];
  };
  function paintHolds() {
    for (const b of holdBtns) {
      const st = a.rows.sticky.get(b.dataset.mod);
      b.className = 'btn sm hold' + (st === 'lock' ? ' lock' : st === 'once' ? ' once' : ''); b.setAttribute('aria-pressed', String(st !== 'off'));
      b.replaceChildren(document.createTextNode(HOLD_NAME[b.dataset.mod] || b.dataset.mod), ...(st === 'off' ? [] : [el('small', '', t(st === 'lock' ? 'rs.js.hold_locked' : 'rs.js.hold_once'))]));
    }
    keys.btn.classList.toggle('held', a.rows.sticky.any());
  }
  a.rows.onPaint = paintHolds;

  // View: the picture size (fit, then the steps), the settings of the picture, the performance line, full screen; a terminal keeps its font and layout rows
  const perfBox = el('span', 'rs-perfinfo'); perfBox.append(a.info.node, a.info.bars);
  const perfOn = () => !!(a.view.perf && a.view.perf.on());
  const paintPerf = () => { perfBox.hidden = !perfOn(); };
  const perf = a.view.perf ? { on: a.view.perf.on, toggle: () => { a.view.perf.toggle(); paintPerf(); } } : null;
  const view = dropdown({
    label: t('rs.js.view'), lead: 'monitor', cls: 'right',
    build: () => {
      if (a.kind === 'ssh') return viewItems({ kind: a.kind, t, zoom: null, rows: a.view.rows ? a.view.rows() : [], perf, font: a.view.font, edit: a.view.edit, layout: a.view.layout });
      const z = zoomState({ percent: a.view.zoom.percent(), fixed: a.view.zoom.fixed() });
      const anyChecked = z.presets.some((p) => p.checked);
      return [
        { head: t('rs.js.img_size') },
        { label: t('rs.js.zoom_fit'), checked: !z.fixed && !anyChecked, disabled: z.fixed, run: a.view.zoom.fit },
        ...z.presets.map((p) => ({ label: p.pct + ' %', icon: 'zoom-in', checked: p.checked, disabled: p.disabled, run: () => a.view.zoom.set(p.pct) })),
        { sep: true },
        ...viewItems({ kind: a.kind, t, zoom: { percent: z.percent, fixed: z.fixed, step: a.view.zoom.step, set: a.view.zoom.set, fit: a.view.zoom.fit }, rows: a.view.rows ? a.view.rows() : [], perf }).slice(3),
        { label: t('rs.js.fullscreen'), icon: 'monitor', run: a.fullscreen },
      ];
    },
  });

  // the side panel (side-panel.js): the clipboard, the files of a terminal and the vault, with icon and word (the icon only on a narrow window)
  const panelBtn = (id, name, label) => {
    const b = el('button', 'btn mbtn pbtn'); b.type = 'button'; b.title = label; b.setAttribute('aria-label', label);
    b.append(icon(name), el('span', 'mlabel', label)); noFocus(b);
    b.addEventListener('click', () => pop.close());
    a.panel.bind(id, b);
    return b;
  };
  const panelBtns = {
    clip: panelBtn('clip', 'clip', t('rs.js.clipboard')),
    ...(a.kind === 'ssh' ? { files: panelBtn('files', 'folder', t('rs.js.files')) } : {}),
    ...(a.vault ? { vault: panelBtn('vault', 'key', t('rs.js.vault')) } : {}),
  };
  const sound = menus.includes('sound') ? dropdown({ label: t('rs.js.sound'), lead: 'volume', iconOnly: true, cls: 'right', build: () => soundItems({ t, rows: a.sound.rows() }) }) : null;

  // more: what the connection menu held (reconnect, another session, own window, the checks, the vault, back), the saved actions, and "End session"
  let inTitle = false;       // the bar stands in the desk's title bar: the desk has no button for the vault yet, so "more" keeps its row there
  const more = dropdown({
    label: t('rs.js.more'), lead: 'more', iconOnly: true, cls: 'right',
    build: () => {
      const has = Object.fromEntries(connectionMenuKeys({ kind: a.kind, vault: !!a.vault && inTitle, inDesk: !!a.inDesk, own: !!a.own }).map((k) => [k, true]));
      return [
        has.reconnect && { label: t('rs.js.reconnect'), icon: 'refresh', run: a.reconnect },
        has.extra && { label: t('rs.js.extra'), icon: 'plus', run: a.extra },
        has.popout && { label: t('rs.js.popout'), icon: 'monitor', run: a.popOut },
        has.pinback && { label: t('rs.js.pinback'), icon: 'logout', run: a.pinBack },
        has.openUrl && { label: t('term.openUrl'), icon: 'globe', run: a.openUrl },
        has.diagAudio && { label: t('rs.js.diag_audio'), icon: 'volume', run: a.diag.audio },
        has.diagClip && { label: t('rs.js.diag_clip'), icon: 'clip', run: a.diag.clip },
        { sep: true },
        ...actionMenuItems({ t, actions: actionItems(a.rows.rows, { kind: a.rows.o.kind, connId: a.rows.o.connId }), label: (d) => a.rows.labelOf(d), press: (d) => a.rows.run(d), add: () => a.rows.newCombo(), edit: (ri, i) => a.rows.edit(ri, i) }),
        { sep: true },
        has.vault && { label: t('rs.js.vault_pw'), icon: 'key', run: a.vault },
        has.back && { label: t('rs.js.back'), icon: 'logout', run: a.back },
        has.disconnect && { label: t('rs.js.session_end'), icon: 'logout', danger: true, run: a.end },
      ].filter(Boolean);
    },
  });

  const msgwrap = el('div', 'msgwrap'); msgwrap.append(frame.msg.node);
  frame.top.append(ricon, conn.wrap, msgwrap, perfBox, ...(windows ? [windows.wrap] : []), keys.wrap, view.wrap, ...Object.values(panelBtns), ...(sound ? [sound.wrap] : []), more.wrap);
  paintPerf();
  /** The tools of the bar by id, for the desk's title bar (desk-link.js): the button a press of the desk's tool stands for. */
  const tools = { session: conn, windows, keys, view, ...Object.fromEntries(Object.entries(panelBtns).map(([id, btn]) => [id, { btn, wrap: btn }])), sound, more };

  // the taskbar
  const bar = el('div', 'taskbar'); frame.bot.append(bar);
  frame.bot.hidden = true;          // empty until a machine's agent tells its windows: a connection without one has no row here
  const addW = el('span', 'tb-wrap'), add = el('button', 'tbtn'); add.type = 'button'; add.title = t('rs.js.wb_add'); add.setAttribute('aria-label', t('rs.js.wb_add')); add.append(icon('plus'));
  add.addEventListener('pointerdown', (e) => e.preventDefault());
  add.addEventListener('click', async () => {
    const apps = await a.taskbar.loadApps();
    const list = appChoices(apps);
    showList(addW, add, list.length ? list.map((p) => ({ label: p.label, run: () => a.taskbar.launch(p.id) })) : [{ label: t('rs.js.wb_none'), disabled: true, run: () => {} }]);
  });
  addW.append(add);
  const programs = createProgramBar({ t, host: bar, tail: [sep(), addW], pop, menuItem, taskbar: a.taskbar });
  /** Draws the groups (remote-apps.js groupWindows) or nothing (no agent: no bar). */
  let deskFed = false;       // the desk's taskbar shows the programs (desk-link.js): no taskbar of our own under the picture
  function renderWindows(groups, st) {
    const available = !!(st && st.available);
    paintWindows(st);
    frame.bot.hidden = !available || deskFed;
    programs.render(available ? groups : []);
  }
  /** The list of the machine's programs over the "+". */
  function showList(anchorWrap, anchorBtn, items) {
    programs.close();
    anchorWrap.querySelector('.tbpop')?.remove();
    const m = el('div', 'menu tbpop'); m.setAttribute('role', 'menu');
    for (const it of items) m.append(menuItem(it, pop.close));
    anchorWrap.append(m); pop.show(m, anchorBtn);
  }
  return {
    pop, renderWindows,
    /** Nothing to refresh by the second: the menus read their values when they open. */
    refresh() {},
    tools,
    /** The microphone is on: the message line says so as long as it is, with the button that ends it. In full screen a message brings the bar in by itself, so the sign is always in sight. */
    setMicLive(on) { if (on) frame.msg.hold('mic', t('rs.js.mic_on'), { label: t('rs.js.mic_stop'), run: a.micStop }); else frame.msg.release('mic'); },
    /** The desk shows the machine's programs in its taskbar: our own taskbar goes (and comes back when the desk no longer does). */
    setDeskFed(on) { deskFed = !!on; if (deskFed) frame.bot.hidden = true; },
    /**
     * The bar stands in the desk's title bar (on) or here (off). While it is there, the row here keeps only its menus: a press of the desk's tool <id> at <x> px (from the frame's left) opens that menu at the top of the frame, under the tool.
     */
    setInTitle(on) {
      inTitle = !!on;
      frame.top.classList.toggle('rs-intitle', !!on); ricon.hidden = !!on || !!a.inDesk; pop.close();
      if (!on) for (const x of Object.values(tools)) if (x && x.menu) x.menu.style.left = '';      // back in the frame: the menus open under their own buttons again
      if (frame.syncBand) frame.syncBand();
    },
    openTool(id, x) {
      const tool = tools[id];
      if (!tool || !tool.btn || (tool.wrap && tool.wrap.hidden)) return false;
      if (tool.menu) { tool.menu.style.left = Math.max(4, Math.min(Math.round(x), innerWidth - 300)) + 'px'; }
      tool.btn.click();
      return true;
    },
  };
}
