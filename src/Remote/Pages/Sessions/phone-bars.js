/* =====================================================================
 * The bands of a phone (docs/PLAN-SESSION-UI.md, Version 2): at the top the info line of 20 px and under it, with an agent, the window chips as icons only (40 px round, long press = names and windows); at the bottom the grid of keys that unfolds
 * and the row of 44 px keys (key-rows.js). The ⋮ sheet is plain rows without section labels (session-parts.js, phoneSheetKeys). Built from the kit's classes like docs/mockups/session-ui.html (SEC-05: text only as textContent, an icon of the machine only as the src of an image).
 * ===================================================================== */
import { el } from './session-core.js';
import { icon } from './sicons.js';
import { appChoices, windowsSignature } from './remote-apps.js';
import { programButton } from './program-button.js';
import { createSheet } from './session-frame.js';
import { phoneSheetKeys } from './session-parts.js';

export const LONG_PRESS_MS = 480;
const KEYS_SHOWN = 'rs.keysrow';
const loadKeysShown = () => { try { return localStorage.getItem(KEYS_SHOWN) === '1'; } catch { return false; } };
const saveKeysShown = (on) => { try { localStorage.setItem(KEYS_SHOWN, on ? '1' : '0'); } catch { /* this page only */ } };

/**
 * @param {object} a  { t, kind, info, rows (KeyRows), settings: { rows() } (setting rows with an id: sound, volume, performance, resolution, frameRate, touchMode, touchSettings (kind 'action'), keyboardFollows), font?, openUrl?, vault, panel (side-panel.js), quick: {paste(), keyboard()}, reconnect, fullscreen, end, taskbar: {click(g), launch(app), loadApps, close(w), activate(w), mode(), setMode(m)} }
 */
export function buildPhoneBars(frame, a) {
  const t = a.t;
  const mk = (opts) => createSheet(frame, opts);
  const only = (s) => { for (const x of frame.sheetList || []) if (x !== s) x.close(); };
  const toggle = (s, fill) => { if (s.isOpen()) return s.close(); only(s); if (fill) fill(); s.open(); };

  // top: ONE bar (the owner's reference of 18 Dec, DECISIONS 32): back, the remote icon, the session pill (dot, name, arrow), the message line, the windows of the machine (with an agent), ⋮.
  // The info line (connection text and load bars) shows under it only while the performance display is on.
  const ibtn = (name, label) => { const b = el('button', 'btn ibtn'); b.type = 'button'; b.title = label; b.setAttribute('aria-label', label); b.append(icon(name)); return b; };
  const bar = el('div', 'phbar');
  const backBtn = ibtn('up', t('rs.js.back')); backBtn.classList.add('phback');
  backBtn.addEventListener('click', () => { if (a.back) a.back(); });
  const ricon = el('span', 'rs-ricon');
  const fav = document.querySelector('link[rel~="icon"]');
  if (fav && fav.getAttribute('href')) { const img = el('img'); img.alt = ''; img.src = fav.getAttribute('href'); img.draggable = false; ricon.append(img); }
  const pill = el('button', 'btn cbtn phpill'); pill.type = 'button'; pill.setAttribute('aria-haspopup', 'dialog');
  pill.append(a.info.dot, el('b', 'cname', a.name || ''), icon('down'));
  const msgwrap = el('div', 'msgwrap'); msgwrap.append(frame.msg.node);
  const winBtn = ibtn('grid', t('rs.js.m_windows')); winBtn.hidden = true;
  const moreBtn = ibtn('more', t('rs.js.menu'));
  // the microphone is on: a small button that says so and ends it with a tap (0.37 micLive)
  const micLive = el('button', 'btn micl'); micLive.type = 'button'; micLive.hidden = true; micLive.title = t('rs.js.mic_stop'); micLive.setAttribute('aria-label', t('rs.js.mic_stop'));
  micLive.append(icon('volume'), el('span', '', t('rs.js.mic_on')));
  micLive.addEventListener('click', () => { if (a.micStop) a.micStop(); });
  bar.append(backBtn, ricon, pill, msgwrap, winBtn, moreBtn);
  const infoRow = el('div', 'rinfo phinfo'); infoRow.append(a.info.node, a.info.bars, micLive);
  // the thin row under the bar: what the person chose to see of the line, and the sign of the microphone as long as it is on (in the bar itself it pushed the menu off the screen)
  const paintInfo = () => { const on = !!(a.perf && a.perf.on()); infoRow.hidden = !on && micLive.hidden; a.info.node.hidden = !on; };
  paintInfo();
  const chips = el('div', 'phchips'); chips.hidden = true;
  frame.top.append(bar, infoRow);

  // bottom: the grid, the key row and the five buttons under it (docs/DECISIONS.md 38)
  const quick = el('div', 'quick'); quick.setAttribute('role', 'toolbar');
  const qbtn = (name, label, run) => {
    const b = el('button', 'btn qbtn'); b.type = 'button'; b.append(icon(name), el('span', '', label));
    b.addEventListener('pointerdown', (e) => e.preventDefault());          // the soft keyboard stays as it is
    if (run) b.addEventListener('click', run);
    quick.append(b); return b;
  };
  qbtn('clipboard', t('rs.js.paste'), () => { a.panel.close(); a.quick.paste(); });
  a.panel.bind('clip', qbtn('copy', t('rs.js.q_clip')));
  if (a.kind === 'ssh') a.panel.bind('files', qbtn('folder', t('rs.js.files')));
  if (a.vault) a.panel.bind('vault', qbtn('key', t('rs.js.vault')));
  qbtn('keyboard', t('rs.js.q_keyboard'), () => { a.panel.close(); a.quick.keyboard(); });
  frame.bot.append(a.rows.gridRoot, a.rows.fitLabel, a.rows.barRoot, quick);
  // a picture gets the height: its key row is there while the person types, or for good when they want it ("Tasten", kept on this device); a terminal is worked with these keys all the time
  let typing = false, wanted = a.kind === 'ssh' || loadKeysShown();
  const showKeys = () => { const on = wanted || typing; a.rows.barRoot.hidden = !on; if (!on) a.rows.setExpanded(false); a.rows.fitLabel.classList.toggle('sr-only', !on); keysBtn?.setAttribute('aria-pressed', String(wanted)); frame.syncBand(); };
  const keysBtn = a.kind === 'ssh' ? null : qbtn('grid', t('rs.js.keys'), () => { wanted = !wanted; saveKeysShown(wanted); showKeys(); });
  showKeys();

  // ⋮ sheet: five lines
  const menu = mk({ title: t('rs.js.menu') });
  const mrow = (ic, label, run, cls = '') => { const b = el('button', 'btn mrow ' + cls); b.type = 'button'; b.append(icon(ic), document.createTextNode(label)); b.addEventListener('click', () => { menu.close(); run(); }); return b; };
  const fillMenu = () => {
    const sg = el('div', 'sg'), rowsById = a.settings ? a.settings.rows() : [];
    const known = {
      copy: () => mrow('copy', t('rs.js.copy'), a.edit.copy), paste: () => mrow('clip', t('rs.js.paste'), a.edit.paste),
      files: () => mrow('folder', t('rs.js.files_open'), a.layout.files),
      newTab: () => mrow('plus', t('rs.js.tab_new'), a.layout.add, a.layout.canAdd() ? '' : 'dis'), closeTab: () => mrow('x', t('rs.js.tab_close'), a.layout.closeTab),
      reconnect: () => mrow('refresh', t('rs.js.reconnect'), a.reconnect), fullscreen: () => mrow('monitor', t('rs.js.fullscreen'), a.fullscreen),
      extra: () => mrow('plus', t('rs.js.extra'), a.extra),
      diagAudio: () => mrow('volume', t('rs.js.diag_audio'), a.diag.audio), diagClip: () => mrow('clip', t('rs.js.diag_clip'), a.diag.clip),
      fontSmaller: () => mrow('zoom-out', t('rs.js.font_smaller'), a.font.smaller), fontLarger: () => mrow('zoom-in', t('rs.js.font_larger'), a.font.larger), fontReset: () => mrow('refresh', t('rs.js.font_reset'), a.font.reset),
      search: () => mrow('search', t('rs.js.search'), a.font.search), openUrl: () => mrow('globe', t('term.openUrl'), a.openUrl),
      vault: () => mrow('key', t('rs.js.vault_pw'), a.vault), disconnect: () => mrow('logout', t('rs.js.disconnect'), a.end, 'dgo'),
    };
    for (const key of phoneSheetKeys({ kind: a.kind, vault: !!a.vault })) {
      // the switch of the keys that fit stands above the last row (only where a set can come: a terminal, or a machine with an agent)
      if (key === 'disconnect' && a.fitKeys && (a.kind === 'ssh' || a.machine)) sg.append(settingRow({ kind: 'switch', label: t('rs.js.fit.switch'), ...a.fitKeys }));
      if ((key === 'copy' || key === 'paste') && !a.edit) continue;
      if (key === 'files' && !(a.layout && a.layout.files)) continue;
      if ((key === 'newTab' || key === 'closeTab') && (!a.layout || (key === 'closeTab' && a.layout.count() < 2))) continue;
      if (known[key]) { sg.append(known[key]()); continue; }
      const r = rowsById.find((x) => x.id === key);
      if (r) sg.append(settingRow(r));
    }
    menu.setBody(sg);
  };
  /** A setting row of the sheet: a switch, a value row that lists its choices, or a plain action. */
  const settingRow = (r) => {
    if (r.kind === 'switch') {
      const lv = el('div', 'lv'), rn = el('div', 'rn'); rn.style.cssText = 'display:flex;gap:8px;align-items:center'; rn.append(document.createTextNode(r.label));
      const sw = el('button', 'sw'); sw.type = 'button'; sw.setAttribute('role', 'switch'); sw.setAttribute('aria-label', r.label); sw.setAttribute('aria-checked', String(!!r.on()));
      sw.addEventListener('click', async () => { await r.toggle(); sw.setAttribute('aria-checked', String(!!r.on())); });
      lv.append(rn, sw); return lv;
    }
    const b = el('button', 'btn mrow'); b.type = 'button';
    if (r.kind === 'action') { b.append(document.createTextNode(r.label)); b.addEventListener('click', () => { menu.close(); r.run(); }); return b; }
    b.append(document.createTextNode(r.label), el('span', 'menu-value', r.value));
    b.addEventListener('click', () => fillChoice(r)); return b;
  };
  /** A setting with a few values: the sheet shows them (the first row leads back); a choice closes the sheet. */
  const fillChoice = (r) => {
    const sg = el('div', 'sg'), back = el('button', 'btn mrow'); back.type = 'button'; back.textContent = '\u2039 ' + r.label; back.addEventListener('click', fillMenu); sg.append(back);
    for (const it of r.items) { const b = el('button', 'btn mrow'); b.type = 'button'; b.textContent = it.label + (it.checked ? '  \u2713' : ''); b.addEventListener('click', () => { menu.close(); it.run(); }); sg.append(b); }
    menu.setBody(sg);
  };

  moreBtn.addEventListener('click', () => toggle(menu, fillMenu));

  // the session pill: the open sessions of this browser, this one ticked, and "End session"
  const sesSheet = mk({ title: t('rs.js.sessions') });
  const fillSessions = () => {
    const sg = el('div', 'sg'); sg.style.margin = '0';
    for (const x of a.sessions ? a.sessions.list() : [{ name: a.name, self: true }]) {
      const b = el('button', 'btn mrow'); b.type = 'button'; b.append(icon((x.href || '').includes('/terminal') || (x.self && a.kind === 'ssh') ? 'terminal' : 'monitor'), el('span', 'rn', String(x.name).slice(0, 60)));
      if (x.self) { b.setAttribute('aria-current', 'true'); b.append(icon('check')); }
      b.addEventListener('click', () => { sesSheet.close(); if (!x.self && a.sessions) a.sessions.open(x); });
      sg.append(b);
    }
    const end = el('button', 'btn mrow dgo'); end.type = 'button'; end.append(icon('logout'), document.createTextNode(t('rs.js.session_end')));
    end.addEventListener('click', () => { sesSheet.close(); a.end(); });
    sg.append(end);
    sesSheet.setBody(sg);
  };
  pill.addEventListener('click', async () => { toggle(sesSheet, fillSessions); if (a.sessions && sesSheet.isOpen()) { await a.sessions.ask(); if (sesSheet.isOpen()) fillSessions(); } });

  // window chips
  let sig = '';
  const winSheet = mk({ title: t('rs.js.m_windows') });
  let lastGroups = [], lastState = null;
  /** Every window of the machine, by program: a tap brings it, the cross closes it; the mode and "Start a program" below. */
  function showAll() {
    only(winSheet);
    const sg = el('div', 'sg'); sg.style.margin = '0';
    for (const g of lastGroups) {
      sg.append(el('p', 'plabel', String(g.name).slice(0, 60)));
      if (!g.windows.length && g.appId) {          // pinned, not running
        const b = el('button', 'btn mrow'); b.type = 'button'; b.append(icon('plus'), document.createTextNode(t('rs.js.bar_start')));
        b.addEventListener('click', () => { winSheet.close(); a.taskbar.launch(g.appId); }); sg.append(b);
      }
      for (const w of g.windows.slice(0, 20)) {
        const row = el('div', 'winrow');
        const main = el('button', 'btn mrow'); main.type = 'button'; main.style.flex = '1 1 auto';
        main.append(el('span', 'rn', String(w.title || g.name).slice(0, 60) + (w.minimized ? ' · ' + t('rs.js.win_min') : '')));
        if (w.active && !w.minimized) main.append(icon('check'));
        main.addEventListener('click', () => { winSheet.close(); a.taskbar.activate(w); });
        const x = el('button', 'btn ghost icon-only'); x.type = 'button'; x.setAttribute('aria-label', t('rs.js.wb_close')); x.append(icon('x'));
        x.addEventListener('click', () => { winSheet.close(); a.taskbar.close(w); });
        row.append(main, x); sg.append(row);
      }
    }
    const apps = lastState && lastState.mode === 'apps';
    const mode = el('button', 'btn mrow'); mode.type = 'button'; mode.append(icon(apps ? 'monitor' : 'app'), document.createTextNode(apps ? t('rs.js.win_mode_desktop') : t('rs.js.win_mode_apps')));
    mode.addEventListener('click', () => { winSheet.close(); a.taskbar.setMode(apps ? 'desktop' : 'apps'); });
    const add = el('button', 'btn mrow'); add.type = 'button'; add.append(icon('plus'), document.createTextNode(t('rs.js.wb_add')));
    add.addEventListener('click', showApps);
    sg.append(el('div', 'menu-sep'), mode, add);
    winSheet.setBody(sg); winSheet.open();
  }
  winBtn.addEventListener('click', () => { if (winSheet.isOpen()) winSheet.close(); else showAll(); });
  const chip = (g) => {
    const b = programButton(g, 'chip round', 40); b.title = String(g.name).slice(0, 80);
    let timer = 0, fired = false;
    b.addEventListener('pointerdown', () => { fired = false; clearTimeout(timer); timer = setTimeout(() => { fired = true; navigator.vibrate?.(8); showWindows(g); }, LONG_PRESS_MS); });
    const stop = () => clearTimeout(timer);
    b.addEventListener('pointerup', stop); b.addEventListener('pointerleave', stop); b.addEventListener('pointercancel', stop);
    b.addEventListener('contextmenu', (e) => e.preventDefault());
    b.addEventListener('click', () => { if (fired) { fired = false; return; } a.taskbar.click(g); });
    return b;
  };
  /** The names and windows of a program: a tap activates, the cross closes, "new window" starts it again. */
  function showWindows(g) {
    only(winSheet);
    const sg = el('div', 'sg'); sg.style.margin = '0';
    sg.append(el('p', 'plabel', String(g.name).slice(0, 60)));
    for (const w of g.windows.slice(0, 20)) {
      const row = el('div', 'winrow');
      const main = el('button', 'btn mrow'); main.type = 'button'; main.style.flex = '1 1 auto'; main.append(el('span', 'rn', String(w.title || g.name).slice(0, 60)));
      main.addEventListener('click', () => { winSheet.close(); a.taskbar.activate(w); });
      const x = el('button', 'btn ghost icon-only'); x.type = 'button'; x.setAttribute('aria-label', t('rs.js.wb_close')); x.append(icon('x'));
      x.addEventListener('click', () => { winSheet.close(); a.taskbar.close(w); });
      row.append(main, x); sg.append(row);
    }
    if (g.appId) { const nw = el('button', 'btn wide'); nw.type = 'button'; nw.style.marginTop = '8px'; nw.append(icon('plus'), document.createTextNode(t('rs.js.wb_new'))); nw.addEventListener('click', () => { winSheet.close(); a.taskbar.launch(g.appId); }); sg.append(nw); }
    winSheet.setBody(sg); winSheet.open();
  }
  async function showApps() {
    only(winSheet);
    const apps = await a.taskbar.loadApps();
    const sg = el('div', 'sg'); sg.style.margin = '0';
    sg.append(el('p', 'plabel', t('rs.js.wb_add')));
    const list = appChoices(apps);
    if (!list.length) sg.append(el('p', 'rm', t('rs.js.wb_none')));
    for (const p of list) { const b = el('button', 'btn mrow'); b.type = 'button'; b.append(el('span', '', p.label)); b.addEventListener('click', () => { winSheet.close(); a.taskbar.launch(p.id); }); sg.append(b); }
    winSheet.setBody(sg); winSheet.open();
  }
  function renderWindows(groups, st) {
    const available = !!(st && st.available);
    lastGroups = available ? groups : []; lastState = st;
    winBtn.hidden = !available;
    chips.hidden = true;          // the windows are behind the windows button now (one bar); the chips stay built for showWindows
    const s = available ? st.mode + '|' + windowsSignature(groups) : '';
    if (s === sig) return;
    sig = s; const keep = chips.scrollLeft;
    chips.replaceChildren();
    if (!available) return;
    const mode = el('button', 'chip round modechip'); mode.type = 'button';
    const apps = st.mode === 'apps';
    mode.setAttribute('aria-label', apps ? t('rs.js.wb_apps') : t('rs.js.wb_desktop')); mode.title = mode.getAttribute('aria-label'); mode.append(icon(apps ? 'app' : 'monitor'));
    mode.addEventListener('click', () => a.taskbar.setMode(apps ? 'desktop' : 'apps'));
    chips.append(mode);
    for (const g of groups) chips.append(chip(g));
    const add = el('button', 'chip round'); add.type = 'button'; add.setAttribute('aria-label', t('rs.js.wb_add')); add.title = t('rs.js.wb_add'); add.append(icon('plus'));
    add.addEventListener('click', showApps);
    chips.append(add); chips.scrollLeft = keep;
  }

  return {
    /** The keyboard of the phone opened or closed. */
    typing(on) { typing = on; showKeys(); },
    menu,
    renderWindows, showWindows,
    setMicLive: (on) => { frame.msg.release('mic'); micLive.hidden = !on; paintInfo(); frame.syncBand(); },          // the message line of the computer's bands holds it there
    /** The performance display was switched (the ⋮ sheet): the info line under the bar follows. */
    paintInfo: () => { paintInfo(); frame.syncBand(); },
    toggleMenu: () => toggle(menu, fillMenu),
    closeSheets: () => only(null),
    only,
    // keeps the key row's pressed state of the unfold in step
    bandChanged: () => frame.syncBand(),
  };
}
