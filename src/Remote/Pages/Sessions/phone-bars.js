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

/**
 * @param {object} a  { t, kind, info, rows (KeyRows), settings: { rows() } (setting rows with an id: sound, volume, performance, resolution, frameRate, touchMode, touchSettings (kind 'action'), keyboardFollows), font?, openUrl?, vault, reconnect, fullscreen, end, taskbar: {click(g), launch(app), loadApps, close(w), activate(w), mode(), setMode(m)} }
 */
export function buildPhoneBars(frame, a) {
  const t = a.t;
  const mk = (opts) => createSheet(frame, opts);
  const only = (s) => { for (const x of frame.sheetList || []) if (x !== s) x.close(); };
  const toggle = (s, fill) => { if (s.isOpen()) return s.close(); only(s); if (fill) fill(); s.open(); };

  // top: the info line (with the message line over it while there is a message) and the chips
  const infoRow = el('div', 'rinfo phinfo'); infoRow.append(a.info.node, a.info.bars, frame.msg.node);
  const chips = el('div', 'phchips'); chips.hidden = true;
  const vaultAnchor = el('button', 'vault-anchor'); vaultAnchor.type = 'button'; vaultAnchor.tabIndex = -1; vaultAnchor.setAttribute('aria-hidden', 'true');
  // the microphone is on: a small button in the info line that says so and ends it with a tap (0.37 micLive)
  const micLive = el('button', 'btn micl'); micLive.type = 'button'; micLive.hidden = true; micLive.title = t('rs.js.mic_stop'); micLive.setAttribute('aria-label', t('rs.js.mic_stop'));
  micLive.append(icon('volume'), el('span', '', t('rs.js.mic_on')));
  micLive.addEventListener('click', () => { if (a.micStop) a.micStop(); });
  infoRow.append(micLive);
  frame.top.append(infoRow, chips, vaultAnchor);

  // bottom: the grid and the row
  frame.bot.append(a.rows.gridRoot, a.rows.barRoot);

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

  // window chips
  let sig = '';
  const winSheet = mk({ title: t('rs.js.m_windows') });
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
    chips.hidden = !available;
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
    menu,
    vaultAnchor, renderWindows, showWindows,
    setMicLive: (on) => { micLive.hidden = !on; frame.syncBand(); },
    toggleMenu: () => toggle(menu, fillMenu),
    closeSheets: () => only(null),
    only,
    // keeps the key row's pressed state of the unfold in step
    bandChanged: () => frame.syncBand(),
  };
}
