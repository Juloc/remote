/* =====================================================================
 * The terminal of an SSH session (PAGE-01: a terminal is script by nature). The server wrote the element .rs-session with the facts this script begins with; the terminal itself (xterm.js, the socket, the
 * one-time ticket, the warning about a host key that changed) is TerminalView, moved from JulOS (terminal.js). This file is the page's own: it builds the same frame as the picture session (docs/DECISIONS.md 20):
 * the same top band, bottom band, key rows and menu (session-frame.js, pc-bars.js, phone-bars.js, key-rows.js, clip-sheet.js, agent-bar.js); only the picture area differs (the terminal).
 * The login is typed here when the connection asks each time and is sent once with the ticket; it is never stored.
 * ===================================================================== */
import { t, fmtNumber, getLang } from './i18n.js';
import { inDeskWindow, readDeskPage, deskTitle } from './desk-open.js';
import { otherSessions, sessionList } from './session-peers.js';
import { readSpec, loginForm, newSid, door, el, allowButton, OWN_NETWORK } from './session-core.js';
import { buildSessionFrame, keepPageSize } from './session-frame.js';
import { TerminalView } from './terminal.js';
import { readDeviceText } from './clipperm.js';
import { createUploader } from './term-upload.js';
import { coverPage } from './cover.js';
import { followVisibleArea } from './phone-area.js';
import { followFullScreen } from './full-picture.js';
import { createKeyLock } from './kb-lock.js';
import { createKeyGrab, browserKey, inTab, outRows } from './keys-grab.js';
import { tabHost, tabKey } from '../c/FrameTabsHost.js';
import { createInfo } from './info-bar.js';
import { connLevel, connText } from './info.js';
import { buildComputerBars } from './pc-bar.js';
import { buildPhoneBars } from './phone-bars.js';
import { linkNumbers } from './session-actions.js';
import { createClipboard } from './clip-page.js';
import { createSidePanel } from './side-panel.js';
import { KeyRows, syncKeys } from './key-rows.js';
import { createAgentBar } from './agent-bar.js';
import { createDeskLink } from './desk-link.js';
import { followLayout, hasKeys, inPhoneShell, layoutQueryOf } from './layout-follow.js';
import { MEDIA_QUERY, isPhone } from './vault-phone-logic.js';
import { createPromptWatch } from './prompt-watch.js';
import { createTermActions } from './term-actions.js';
import { setById, loadFitOn, saveFitOn } from './key-sets.js';
import { Reattach, onReturn, isDrop } from './reattach.js';
import { createStill } from './still.js';
import { drawTerminal } from './term-still.js';
import { openExtra, isExtra } from './extra-session.js';
import { offerKept, keptItems, minutesSince } from './kept-take.js';
import { newTabs, leaf, leaves, split, remove, rects, neighbor, resize, autoDir, canAddTab, canSplit, stepTab, freeSlot, MAX_TABS, MAX_PANES } from './term-layout.js';
import { icon } from './sicons.js';
import { createFilesPanel } from './files-panel.js';
import { dropZone } from './file-drag.js';
import { findLastUrl, bufferLines } from './terminal-url.js';

const root = document.querySelector('.rs-session');
if (root) TerminalSession(root);

function TerminalSession(rootEl) {
  const spec = readSpec(rootEl);
  deskTitle(spec.name);       // the window of the desk is named like the connection (decision 21); the shell title is added when it changes
  const layoutQuery = matchMedia(layoutQueryOf(MEDIA_QUERY, inDeskWindow(readDeskPage())));
  let phone = isPhone(layoutQuery);              // the layout now: it follows the width and a turn of the device (relayout below)
  const frame = buildSessionFrame(rootEl, { phone }); keepPageSize();
  const host = tabHost();                      // the page of tabs around this one (docs/PLAN-TABS.md), or null; a terminal goes on in the back
  const toConnections = () => { if (host) host.start(); else location.href = '/connections'; };
  // like the desktop session: the session fills the whole viewport and the page behind it takes no focus (faults 10 and 17)
  rootEl.classList.add('full-window', 'rs2');
  rootEl.classList.toggle('rs-phone', phone); rootEl.classList.toggle('rs-pc', !phone);
  const cover = coverPage(rootEl);
  addEventListener('pagehide', () => cover.release()); addEventListener('pageshow', (e) => { if (e.persisted) cover.cover(); });
  const sid = newSid();
  let vault = null, promptTimer = 0, openVault = null;
  // the password questions of the shell in front: the vault's suggestion comes and goes with them (prompt-watch.js)
  const prompts = createPromptWatch({ prompt: () => vault.prompt(), again: () => vault.promptAgain(), answered: () => vault.promptAnswered(), over: () => vault.promptOver() });
  /** Before anything is sent to the shell: a text that answers a password question never enters the clipboard history. */
  const guard = (text) => { if (view && view.asksPassword()) clipboard.history.skip(text); };
  let view = null;       // the shell in front (the focused pane); every pane keeps its own state in `panes` below
  let layout = newTabs('p0'), seq = 1;
  const panes = new Map();
  let inBack = false;       // another tab of the page around this one is in front
  let grabbed = false;      // the session has the keys (keys-grab.js)
  /* leaving the view does not end a kept shell (docs/SESSION-KEEP.md); with keeping off it does, so the person is asked first */
  let leaving = false;
  const endsOnLeave = () => [...panes.values()].some((p) => p.view && p.view.endsWithPage);
  function askLeave(go) {
    if (leaving || !endsOnLeave()) return go();
    frame.message(t('rs.js.leave_ends'), [{ label: t('rs.js.stay'), primary: true, run: () => { frame.hideMessage(); if (view) view.focus(); } }, { label: t('rs.js.leave'), run: () => { leaving = true; go(); } }]);
  }
  // the back of the browser or the phone, a closed tab: the browser asks with its own words
  addEventListener('beforeunload', (e) => { if (!leaving && endsOnLeave()) { e.preventDefault(); e.returnValue = ''; } });
  /** The cross of the bar: back to the start. */
  const leave = () => askLeave(toConnections);
  const layoutApi = {};     // what the menus ask of the tabs and panes (filled below)
  const hasVault = !!rootEl.dataset.vault;
  const info = createInfo({ phone });

  /** A short note goes to the message line of the top band (nothing lies over the terminal). */
  const note = (text, ms) => frame.msg.say(text, ms);
  /* the keyboard of a phone: the page stays above it, and one closed with the back gesture lets go of its field, so the next tap opens it again (phone-area.js) */
  const typing = () => !!document.activeElement && document.activeElement.classList.contains('term-kb');
  const area = phone ? followVisibleArea({ root: rootEl, onKeyboard: (open) => { rootEl.classList.toggle('kb-open', open); if (!open && typing()) document.activeElement.blur(); ui?.typing?.(open); } }) : null;
  const toggleKeyboard = () => { if (!view) return; if (typing() && area && area.open()) document.activeElement.blur(); else view.focusInput(); };
  followFullScreen({ root: rootEl, frame, active: () => !phone, onChange: (on) => { desk.full(on); if (on) note(t('rs.js.full_hint'), 4000); }, onTop: (on) => grab.bar(on) });
  /* all keys are the shell's while the session is in front (keys-grab.js): the browser's own answer to a shortcut is stopped, copy and paste stay (term-keys.js); in full screen the system keys come too (kb-lock.js) */
  const deskPage = readDeskPage();
  const lock = createKeyLock({ doc: document, nav: host ? window.parent.navigator : navigator, desk: inDeskWindow(deskPage) ? { win: window, origin: deskPage.deskOrigin } : null, say: (text) => note(text, 6000), texts: { locked: t('rs.js.kblock_on'), unavailable: t('rs.js.kblock_off') } });
  const grab = createKeyGrab({
    win: window, picture: frame.stage, overlay: frame.overlay, storage: localStorage, tab: inTab, computer: () => (!phone || hasKeys()) && !inPhoneShell(),
    mine: (target) => !!target && !!target.classList && target.classList.contains('xterm-helper-textarea'), live: () => !!view && view.connected && !inBack,
    first: (e) => tabKey(e, host), closes: () => !!(ui.pop && ui.pop.isOpen()) || !!panel.current(),
    down: (e) => { if (browserKey(e)) e.preventDefault(); }, up: () => {},
    focus: () => { if (view && (!phone || hasKeys())) view.focus(); }, blur: () => { if (frame.stage.contains(document.activeElement)) document.activeElement.blur(); },
    release: () => {}, changed: (on) => { grabbed = on; lock.want(on); ui.refresh?.(); }, say: note, texts: { first: t('rs.js.keys_first'), left: t('rs.js.keys_left'), edge: t('rs.js.keys_edge'), back: t('rs.js.keys_back') },
  });
  setInterval(() => grab.refresh(), 1000);
  const fullscreen = () => { if (document.fullscreenElement) document.exitFullscreen(); else if (rootEl.requestFullscreen) rootEl.requestFullscreen().catch(() => {}); };
  const zoom = (d) => { if (view) view.zoom(d); };

  /* the keys of a phone: the bottom row and the grid (key-rows.js), the same as the desktop's, sending terminal keys */
  const rows = new KeyRows({
    kind: 'terminal', connId: spec.id, say: note,
    down: (sym) => { if (view) view.sendKeyEvent(true, sym); }, up: (sym) => { if (view) view.sendKeyEvent(false, sym); },
    actions: {
      keyboard: () => toggleKeyboard(),
      // the one paste: the device's clipboard, else the newest of the history; never both
      pastetext: async () => { if (!view || !view.ready) return; await clipboard.wire.paste({ read: () => readDeviceText({ onHint: (h) => note(t(h)) }), send: (text) => view.paste(text), problem: (key) => { if (key) note(t(key), 4000); }, refused: (key) => { panel.open('clip'); if (key) note(t(key), 6500); } }); if (!panel.hasFocus()) view.focus(); },
      clip: () => panel.toggle('clip'),
      menu: () => ui.toggleMenu && ui.toggleMenu(),
      rows: () => rows.setExpanded(!rows.expanded),
      zoomin: () => zoom(1), zoomout: () => zoom(-1),
      sendfile: () => { if (view) view.pickFiles(); }, fullscreen,
    },
  });
  rows.onToggle = () => frame.syncBand();
  // the keys that fit: in a terminal session always those of a terminal (key-sets.js); the menu has the switch
  rows.setFit(setById('terminal', t('rs.js.fit.terminal'), getLang()), loadFitOn(localStorage));
  const fitKeys = { on: () => loadFitOn(localStorage), toggle: () => { saveFitOn(localStorage, !loadFitOn(localStorage)); rows.setFit(rows.fit, loadFitOn(localStorage)); } };
  syncKeys(rows);

  /* the side panel: the clipboard, the files and the vault (side-panel.js) */
  const panel = createSidePanel({ root: rootEl, frame, phone: () => phone, onLeave: () => { if (view) view.focus(); } });
  const clipPane = panel.add('clip', { title: t('rs.js.clipboard') });
  const filesPane = panel.add('files', { title: t('rs.js.files') });
  const vaultPane = hasVault ? panel.add('vault', { title: t('rs.js.vault') }) : null;
  const quick = { paste: () => edit.paste(), keyboard: () => toggleKeyboard() };

  const agentBar = createAgentBar({ spec, phone: () => phone, info, connected: () => !!view && view.connected, ui: () => ui, onState: (st) => { if (desk) desk.windows(st); } });
  /** Copy and paste are rows of the menu (PC: View menu, phone: the sheet), not only the keys and the context menu of the terminal. */
  const edit = {
    has: () => !!view && !!view.getSelection(),
    copy: async () => { if (!view) return; if (!view.getSelection()) return note(t('rs.js.clip_selected_none')); await view.copy(); view.focus(); },
    paste: async () => { if (view && view.ready) await view.pasteFromClipboard(); },
  };
  const font = { smaller: () => zoom(-1), larger: () => zoom(1), reset: () => { if (view) view.resetFont(); }, search: () => { if (view) view.openSearch(); } };
  /** Opens the last https address on the screen (the sign-in of Claude Code or Codex) in the browser; none: a notice in the message line. */
  function openUrl() {
    const url = findLastUrl(bufferLines(view && view.term && view.term.buffer && view.term.buffer.active));
    let host = ''; try { host = url ? new URL(url).host : ''; } catch { /* no host */ }
    if (!host) return note(t('term.noUrl'));
    note(t('term.openingUrl', { host }));
    window.open(url, '_blank', 'noopener,noreferrer');
  }
  const common = { t, kind: 'ssh', notes: spec.notes, keyOuts: () => outRows(grab, t), machine: !!spec.machine, info, vault: hasVault ? () => { if (openVault) openVault(); } : null, reconnect: () => reconnect(), fullscreen, end: () => end(), disconnect: () => end(), openUrl, font, taskbar: agentBar.taskbar, settings: { rows: () => [] }, edit, layout: layoutApi };
  // the same band as a picture's (pc-bars.js), with the content of a terminal: its keys, its combinations, the font and the search (session-parts.js)
  const inDesk = inDeskWindow(readDeskPage());
  const top = { name: spec.name, sessions: sessionList({ name: spec.name, inDesk }), back: () => askLeave(toConnections) };      // what the bar at the top shows on both layouts
  /** What the phone view asks of this page (phone-bars.js). */
  function phoneThings() {
    return {
      mark: { key: spec.id, sign: rootEl.dataset.sign, colour: rootEl.dataset.colour, label: rootEl.dataset.label },
      editHref: rootEl.dataset.quick === '1' ? null : `/connections/${spec.id}`,
      numbers: () => [view && view.connected ? view.rtt : null, 0, 0, level],
      line: (ms) => linkNumbers({ ms, fps: 0, kbps: 0 }, { terminal: true, t, num: (n, d) => fmtNumber(n, d) }),
      keyboard: { toggle: () => toggleKeyboard() },
      font: { size: () => (view ? view.fontSize : 0), step: (d) => zoom(d) },
      term: {
        search: () => font.search(), copy: () => edit.copy(), paste: () => edit.paste(), openUrl: () => openUrl(), layout: layoutApi,
        tabs: { list: () => layout.tabs.map((tb, i) => ({ index: i, on: i === layout.current, name: tabLabel(tb, i) })), select: (i) => selectTab(i) },
      },
      files: true,
      sender: { files: () => { if (view) view.pickFiles(); } },
      fullscreen: () => fullscreen(),
    };
  }
  const buildBands = () => (phone
    ? buildPhoneBars(frame, { ...common, ...top, panel, rows, fitKeys, ph: phoneThings() })
    : buildComputerBars(frame, { toDesk: () => desk?.refresh(),
      ...common, ...top, panel, inDesk, rows, id: spec.id, colour: rootEl.dataset.colour, label: rootEl.dataset.label, leave, layout: layoutApi, sound: {},
      go: (m) => { location.href = '/session/' + m.id; }, focus: () => { if (view) view.focus(); }, keysTaken: () => grabbed,
      editConnection: rootEl.dataset.quick === '1' ? null : () => { location.href = '/connections/' + spec.id; },
      font: { ...font, size: () => view?.fontSize ?? 14 }, transfer: () => [],
      windows: { state: () => agentBar.wb.state, refresh: () => agentBar.wb.poll(), setMode: agentBar.taskbar.setMode, loadApps: agentBar.taskbar.loadApps, launch: agentBar.taskbar.launch, activate: agentBar.taskbar.activate },
    }));
  let level = 'bad';          // the last level of the line, for the numbers of the phone view
  let ui = buildBands();
  /* the JulOS desk (desk-link.js, docs/DECISIONS.md 32), as a picture session: the shell and the programs of its machine stand in the desk's taskbar, the bar in the title bar of the window */
  const desk = createDeskLink({
    conn: spec.id, name: spec.name, t, kind: 'ssh', vault: hasVault, ui: () => ui, path: location.pathname, colour: spec.colour, label: spec.label,
    sizing: (on) => { for (const p of panes.values()) p.view?.hold(on); },
    act: (action, what) => {
      if (action === 'end') return end();
      if (action === 'again') { if (openExtra({ win: window, pathname: location.pathname, name: spec.name, inDesk: inDeskWindow(readDeskPage()) }) === 'blocked') note(t('rs.js.extra_blocked'), 4000); return undefined; }
      const tab = layout.tabs.findIndex((tb) => tabId(tb) === what);          // its tabs are its programs in the desk's taskbar
      if (tab < 0) return agentBar.taskbar.fromDesk(action, what);
      return action === 'activate' ? selectTab(tab) : action === 'close' ? closeTab(tab) : undefined;
    },
  });
  let toldUp = false;          // one session for the whole page, however many tabs of the shell it has
  const tellDesk = () => { const up = anyUp(); if (up === toldUp) return; toldUp = up; if (up) { desk.connected(); still.connected(); } else { desk.lost(); still.stop(); } };
  /* the last picture for the start page (term-still.js): of the shell in front, never while it asks for a password */
  const still = createStill({ connId: spec.id, frame: () => (view && view.connected && !document.hidden && !view.asksPassword() ? drawTerminal(view.term, view.term?.options.theme || {}) : null) });
  ui.renderWindows([], { available: false });          // no agent known yet: no taskbar

  /* the clipboard (clip-page.js): the history of all servers, the pins and the panel */
  const clipboard = createClipboard({
    root: rootEl, spec, panel, pane: clipPane, say: note,
    actions: {
      target: () => (view && view.connected ? { kind: 'terminal', conn: spec.id, bracketed: !!view.term?.modes?.bracketedPasteMode } : null),
      secret: () => !!view && view.asksPassword(),
      type: (text) => view.paste(text),
      // the uploader is made further down and used only after a press
      upload: (blob, name) => uploader.upload([new File([blob], name, { type: blob.type })], { dir: view.cwd || '' }),
    },
    phone: () => phone, others: () => otherSessions(top.sessions),
    tools: {
      sendText: (text) => { if (!text) return 'empty'; if (!view || !view.connected) return 'offline'; clipboard.wire.deviceText(text); view.paste(text); return 'sent'; },
      typeText: async (text) => { if (!view || !view.connected) return false; guard(text); view.sendText(text); return true; },
      pickFiles: () => { if (view) view.pickFiles(); },
      selection: () => (view ? view.getSelection() : ''),
    },
  });

  /** The vault (Vaultwarden): it shows in the side panel; a password is typed as the UTF-8 bytes of the text, which the shell takes as it is. */
  async function mountTheVault() {
    const d = rootEl.dataset;
    const { mountVault } = await import('./vault-ui.js');
    const { typedText } = await import('./vault-type.js');      // the shell takes bytes as they come: only text that is typed whole and without control characters goes in
    vault = mountVault({
      root: rootEl, host: vaultPane, stage: frame.stage,
      config: { origin: d.vault, host: d.host || '', port: Number(d.port) || 0, kind: 'ssh', user: spec.user, itemId: d.vaultItem || '', name: spec.name },
      target: { connected: () => !!view && view.connected, type: async (text) => { if (!view || !view.connected) return false; const typed = typedText(text); if (typed === null) throw Object.assign(new Error('type_invalid'), { code: 'vault.type_invalid' }); view.sendText(typed); return true; }, focus: () => { if (view) view.focus(); } },
      remember: async (id) => (await door('POST', '/api/remote/vault-item', { connection: spec.id, item: id || '' })).ok,
      onSecret: (text) => clipboard.history.skip(text),
    });
  }
  if (hasVault) { openVault = () => panel.open('vault'); mountTheVault(); }

  /** After the output of the host settles: does the cursor's line ask for a password? Then the vault's suggestion comes over the terminal, and goes when the line no longer asks. The text is never stored or logged. */
  function watchPrompt() {
    if (!vault) return;
    clearTimeout(promptTimer);
    promptTimer = setTimeout(() => { if (view) prompts.check({ asks: view.asksPassword(), line: view.cursorLine() }); }, 150);
  }

  /* the info: the dot and the latency every second (no frame rate: there is no picture; the machine's load comes from the agent poll) */
  function updateInfo() {
    const now = Date.now(), connected = !!view && view.connected, fp = panes.get(layout.tabs[layout.current].focus);
    level = connLevel({ connected, reconnecting: !!fp && fp.reconnecting, ms: connected ? view.rtt : null, reconnectedAt: fp ? fp.reconnectedAt : 0, now });
    info.setConn(level, connText({ fps: 0, ms: connected ? view.rtt : null, kbps: 0 }, (n) => fmtNumber(n, 1), { phone: phone, terminal: true }), { ms: connected ? view.rtt : null, fps: 0, kbps: 0 });
  }
  setInterval(() => { if (!document.hidden) updateInfo(); }, 1000); updateInfo();

  /** The phone test changed (the window made wider or narrower, the device turned): the bands are built again for the other layout on the same stage; the terminal and its connection stay. */
  function relayout(next) {
    phone = next;
    if (ui.pop) ui.pop.close();
    rootEl.classList.toggle('rs-phone', phone); rootEl.classList.toggle('rs-pc', !phone);
    info.setPhone(phone);
    frame.reset(phone);
    ui = buildBands();
    panel.layout();
    filesPanel.relayout();
    ui.renderWindows([], { available: false });
    render();
    desk.relayout(); agentBar.redraw(); updateInfo(); frame.syncBand();
  }
  followLayout(layoutQuery, relayout);

  const uploader = createUploader({ get view() { return view; }, say: note });

  /* the files: the lists, copying between computers and dragging (files-panel.js, docs/DECISIONS.md 42) */
  const filesPanel = createFilesPanel({ sheet: filesPane, connId: spec.id, admin: spec.settings, name: spec.name, phone: () => phone, setWide: (on) => panel.setWide(on), say: note, terminal: () => view });
  filesPane.hooks({ onOpen: () => filesPanel.show(), onClose: () => filesPanel.hidden() });
  dropZone(frame.stage, (target) => {
    const p = [...panes.values()].find((q) => q.box.contains(target)) || panes.get(layout.tabs[layout.current].focus);
    const zone = filesPanel.terminalTarget(p && p.view);
    return zone && { ...zone, box: p.box };
  });
  layoutApi.files = () => panel.toggle('files');
  if (phone) panel.restore();

  /* what the menu of the terminal asks of this page (term-actions.js) */
  const actions = createTermActions({
    conn: spec.id, person: rootEl.dataset.person || '', view: () => view, say: note, pins: clipboard.pins, peers: top.sessions, secret: guard,
    showFolder: (folder) => filesPanel.go(folder),
  });
  top.sessions.onPut((message) => actions.receive(message));

  /* ---------- tabs and panes (docs/PARITY-0.37.md, term-layout.js): every pane is its own shell with its own ticket and socket and its own tmux session on the target (the number `num` is the tab of the ticket) ---------- */
  const tabsEl = el('div', 'term-tabs'); tabsEl.hidden = true; frame.top.after(tabsEl);
  const cur = () => layout.tabs[layout.current];
  const focusPane = () => panes.get(cur().focus);
  const anyUp = () => [...panes.values()].some((p) => p.view && p.view.connected);

  function makePane(id) {
    const num = freeSlot([...panes.values()].map((q) => q.num));       // the pane's tmux session on the target: a closed number is taken again
    const box = el('div', 'term-pane'), over = el('div', 'rs-overlay'); over.hidden = true; over.setAttribute('role', 'status');
    const wait = el('div', 'term-wait'); wait.hidden = true; wait.setAttribute('role', 'status');
    const now = el('button', 'rs-btn', t('rs.js.reconnect_now')); now.type = 'button';
    now.addEventListener('pointerdown', (e) => e.preventDefault());        // the soft keyboard stays as it is
    wait.append(el('span', '', t('rs.js.reattaching')), now);
    box.append(over, wait); frame.stage.append(box);
    const p = { id, num, sid: id === 'p0' ? sid : newSid(), box, over, wait, view: null, login: { password: undefined, username: undefined }, reattach: new Reattach(), keep: false, intentional: false, retryTimer: 0, watchTimer: 0, triedAt: null, dropped: false, wasUp: false, everConnected: false, reconnecting: false, reconnectedAt: 0, title: '' };
    now.addEventListener('click', () => { p.reattach.reset(); tryAgain(p); });
    box.addEventListener('pointerdown', () => { if (cur().focus !== id && leaves(cur().tree).includes(id)) setFocus(id, false); }, true);
    panes.set(id, p); return p;
  }
  /** A message with buttons inside one pane (the other panes go on). */
  function paneMsg(p, text, buttons = [], busy = false) {
    p.over.replaceChildren(); p.over.hidden = false; p.over.classList.toggle('busy', busy);
    p.over.append(el('p', 'rs-msg', text));
    if (buttons.length) { const row = el('div', 'rs-actions'); for (const b of buttons) { const n = el('button', 'rs-btn' + (b.primary ? ' primary' : ''), b.label); n.type = 'button'; n.addEventListener('click', b.run); row.append(n); } p.over.append(row); }
  }
  const paneHide = (p) => { p.over.hidden = true; p.over.replaceChildren(); };
  const tabLabel = (tb, i) => { const p = panes.get(tb.focus); return (p && p.title) || t('rs.js.tab_n', { n: i + 1 }); };

  function setFocus(id, focusInput = true) {
    cur().focus = id;
    const p = panes.get(id);
    const next = p ? p.view : null;
    if (next !== view) prompts.reset();          // the suggestion belongs to the shell in front
    view = next;
    watchPrompt();
    for (const q of panes.values()) q.box.classList.toggle('focus', q === p && !phone && leaves(cur().tree).length > 1);
    if (p && p.title) document.title = p.title + ' · ' + spec.name;
    if (focusInput && view) view.focus();
  }
  /** Shows the panes of the current tab where the tree puts them (a phone shows only the focused pane, full size), hides the others. */
  function render() {
    const tb = cur(), ids = leaves(tb.tree), rs = rects(tb.tree);
    for (const p of panes.values()) {
      const on = phone ? p.id === tb.focus : ids.includes(p.id);
      p.box.hidden = !on;
      if (on) {
        const r = phone ? { x: 0, y: 0, w: 1, h: 1 } : rs[p.id], pct = (n) => (n * 100).toFixed(4) + '%';
        Object.assign(p.box.style, { left: pct(r.x), top: pct(r.y), width: pct(r.w), height: pct(r.h) });
      }
      if (p.view) p.view.setShown(on);
    }
    setFocus(tb.focus, false);
    renderTabs();
  }
  /** A tab for the desk: a name that stays while the tab lives, whatever pane is in front. */
  const tabIds = new WeakMap();
  function tabId(tb) { if (!tabIds.has(tb)) tabIds.set(tb, 'tab' + seq++); return tabIds.get(tb); }
  function renderTabs() {
    desk.tabs(layout.tabs.map((tb, i) => ({ id: tabId(tb), title: tabLabel(tb, i) })), tabId(cur()));
    tabsEl.hidden = layout.tabs.length < 2;
    tabsEl.replaceChildren();
    layout.tabs.forEach((tb, i) => {
      const b = el('button', 'term-tab' + (i === layout.current ? ' on' : ''), tabLabel(tb, i)); b.type = 'button'; b.addEventListener('click', () => selectTab(i));
      if (!phone) { const x = el('span', 'term-tab-x', '×'); x.setAttribute('role', 'button'); x.setAttribute('aria-label', t('rs.js.tab_close')); x.addEventListener('click', (e) => { e.stopPropagation(); closeTab(i); }); b.append(x); }
      tabsEl.append(b);
    });
    if (canAddTab(layout)) { const add = el('button', 'term-tab add'); add.type = 'button'; add.setAttribute('aria-label', t('rs.js.tab_new')); add.append(icon('plus')); add.addEventListener('click', newTab); tabsEl.append(add); }
  }
  const limitNote = () => note(t('rs.js.tab_limit', { tabs: MAX_TABS, panes: MAX_PANES }));
  function selectTab(i) { if (i === layout.current || i < 0 || i >= layout.tabs.length) return; layout.current = i; render(); if (view) view.focus(); }
  function newTab() {
    if (!canAddTab(layout)) return limitNote();
    const p = makePane('p' + seq++);
    layout.tabs.push({ tree: leaf(p.id), focus: p.id }); layout.current = layout.tabs.length - 1;
    render(); beginPane(p);
  }
  function splitPane(dir) {
    if (phone || !canSplit(layout)) return limitNote();
    const tb = cur(), from = panes.get(tb.focus), d = dir === 'auto' ? autoDir(from.box.clientWidth, from.box.clientHeight) : dir;
    const p = makePane('p' + seq++);
    tb.tree = split(tb.tree, tb.focus, d, p.id); tb.focus = p.id;
    render(); beginPane(p);
  }
  function closeTab(i) {
    const tb = layout.tabs[i]; if (!tb) return;
    if (layout.tabs.length === 1) return end();
    for (const id of leaves(tb.tree)) dropPane(id);
    layout.tabs.splice(i, 1); layout.current = Math.min(layout.current > i ? layout.current - 1 : layout.current, layout.tabs.length - 1);
    render(); if (view) view.focus();
  }
  function closePane(id) {
    if (!panes.has(id)) return;
    if (panes.size === 1) return end();
    const ti = layout.tabs.findIndex((tb) => leaves(tb.tree).includes(id));
    const tb = layout.tabs[ti], ids = leaves(tb.tree), at = ids.indexOf(id), next = remove(tb.tree, id);
    dropPane(id);
    if (!next) { layout.tabs.splice(ti, 1); layout.current = Math.max(0, Math.min(layout.current, layout.tabs.length - 1)); }
    else { tb.tree = next; if (tb.focus === id) tb.focus = leaves(next)[Math.min(at, leaves(next).length - 1)]; }
    render(); if (view) view.focus();
  }
  function dropPane(id) {
    const p = panes.get(id); if (!p) return;
    p.intentional = true; stopTries(p); frame.msg.release('conn:' + id);
    if (p.view) { p.view.finish(); p.view.destroy(); p.view = null; }
    p.box.remove(); panes.delete(id);
    if (!anyUp()) agentBar.stop();
  }
  /** What the keys of the terminal ask for (term-keys.js): true when this page handled it. */
  function command(p, cmd) {
    switch (cmd.a) {
      case 'newTab': newTab(); return true;
      case 'nextTab': selectTab(stepTab(layout, 1)); return true;
      case 'prevTab': selectTab(stepTab(layout, -1)); return true;
      case 'tab': selectTab(Math.min(cmd.index, layout.tabs.length - 1)); return true;
      case 'closePane': closePane(p.id); return true;
      case 'split': splitPane(cmd.dir); return true;
      case 'focus': { if (phone) return true; const to = neighbor(cur().tree, cur().focus, cmd.dir); if (to) setFocus(to); return true; }
      case 'resize': { if (phone) return true; cur().tree = resize(cur().tree, cur().focus, cmd.dir); render(); return true; }
      default: return false;
    }
  }
  /** The rows of the menus: a new tab, split, close (the computer's View menu and the phone's sheet). */
  layoutApi.canAdd = () => canAddTab(layout); layoutApi.canSplit = () => !phone && canSplit(layout);
  layoutApi.add = newTab; layoutApi.split = splitPane; layoutApi.count = () => layout.tabs.length; layoutApi.panes = () => (cur() ? leaves(cur().tree).length : 1);
  layoutApi.closePane = () => { const p = focusPane(); if (p) closePane(p.id); }; layoutApi.closeTab = () => closeTab(layout.current);

  /* ---------- a pane's connection ---------- */
  const stopTries = (p) => { clearTimeout(p.retryTimer); clearTimeout(p.watchTimer); p.triedAt = null; };
  function beginPane(p, take = null) {
    stopTries(p); p.intentional = false; p.dropped = false; p.wait.hidden = true;
    if (spec.ask && !take && p.login.password === undefined) return askPane(p, '');
    frame.hideMessage(); paneHide(p);
    if (p.view) { p.view.finish(); p.view.destroy(); p.view = null; }          // a new shell in its place: the old one is let go
    agentBar.stop();
    frame.msg.hold('conn:' + p.id, t('rs.js.connecting'));
    paneMsg(p, t('rs.js.connecting'), [{ label: t('rs.js.cancel'), run: () => (panes.size > 1 ? closePane(p.id) : end()) }], true);       // over the terminal until it is connected (fault 3)
    p.view = new TerminalView({
      take, conn: { id: spec.id, name: spec.name, kind: spec.kind, program: spec.program, workDir: spec.workDir }, sid: p.sid, tab: p.num, container: p.box, password: p.login.password, username: p.login.username, externalKeyboard: matchMedia('(pointer: coarse)').matches,
      context: actions, onEnter: () => { if (p === focusPane()) prompts.entered(); },
      onOutput: () => { if (p === focusPane()) watchPrompt(); }, onFiles: (files, o) => { for (const f of files) if (/^image\//.test(f.type)) clipboard.wire.deviceImage(f); return uploader.upload(files, o); }, onFileResult: (i) => uploader.results(i),
      onCopied: (text) => clipboard.wire.machineText(text), onPasted: (text) => clipboard.wire.deviceText(text),
      onNoClipboard: async () => { const newest = clipboard.history.list()[0]; if (newest) await clipboard.wire.insert(newest); return !!newest; },
      onNote: (text, ms) => note(text, ms), onKeyUsed: () => rows.sticky.consume(), onCommand: (cmd) => command(p, cmd),
      onState: (state, i) => onPaneState(p, state, i),
      onTitle: (text) => { p.title = text || ''; if (p === focusPane() && text) { document.title = text + ' · ' + spec.name; deskTitle(spec.name + ' · ' + text); } renderTabs(); },
      onAuthExpired: () => { stopTries(p); p.wait.hidden = true; clipboard.share.signOut(); frame.message(t('rs.js.session_ended'), [back()]); },
    });
    if (p === focusPane()) view = p.view;
    p.login.password = undefined;       // the view holds it for this one try; a retry asks again
    p.view.connect();
  }

  /** One try to attach to the running tmux session again: the same view connects anew, so the last screen stays until tmux draws it. */
  function tryAgain(p) {
    if (p.intentional || !panes.has(p.id) || !p.view) return;
    stopTries(p); p.triedAt = Date.now(); paneHide(p); p.wait.hidden = false; p.reconnecting = true;
    p.watchTimer = setTimeout(() => { if (p.view && !p.view.connected) p.view.drop('silence'); }, 20000);     // a try that never answers
    p.view.connect();
  }
  /** The page is back from the background, or the network is. */
  function comeBack(away) {
    for (const p of panes.values()) {
      if (!p.view) continue;
      const kept = !!p.view.kept;
      const what = onReturn({ connected: p.view.connected, keep: p.keep || kept, everConnected: p.everConnected, dropped: p.dropped, trying: p.triedAt === null ? null : Date.now() - p.triedAt, intentional: p.intentional, canAsk: !!spec.ask && !kept });
      if (what === 'try') { p.reattach.reset(); tryAgain(p); }
      // a probe that stays unanswered drops the line by itself; a server without pings is given up only where nothing is lost (tmux)
      else if (what === 'probe' && p.view.probe(away) === 'reconnect' && (p.keep || kept) && away > 15000) p.view.drop('hidden');
    }
  }
  let hiddenAt = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { hiddenAt = Date.now(); return; }
    const away = hiddenAt ? Date.now() - hiddenAt : 0; hiddenAt = 0;
    comeBack(away);
  });
  addEventListener('online', () => comeBack(0));

  function onPaneState(p, state, i) {
    const key = 'conn:' + p.id;
    if (state === 'connected') {
      if (p.everConnected) p.reconnectedAt = Date.now();
      p.everConnected = true; p.reconnecting = false; p.dropped = false; stopTries(p);
      p.keep = !!i && i.keep === 'tmux'; p.reattach.reset();
      frame.msg.release(key); frame.hideMessage(); paneHide(p); p.wait.hidden = true;
      try { sessionStorage.setItem('rs.here.' + spec.id, '1'); } catch { /* the question comes instead */ }
      if (p === focusPane()) { if (!panel.hasFocus()) p.view.focus(); }
      agentBar.start(); tellDesk(); return;
    }
    if (state === 'connecting') { p.reconnecting = p.everConnected; if (!p.dropped) frame.msg.hold(key, t('rs.js.connecting')); return; }     // a reattach has its own line
    stopTries(p);
    if (i && i.dialog) { paneHide(p); p.wait.hidden = true; return; }           // the host-key warning of the view is on the screen (the waiting box must not lie over it)
    frame.msg.release(key); rows.releaseMods(); if (!anyUp()) agentBar.stop();
    tellDesk();
    // another pane could not open (too many sessions, a refusal): the pane closes with a note, the others go on
    if (panes.size > 1 && !p.everConnected) { note(i && i.message ? i.message : t('rs.js.ended'), 6000); closePane(p.id); return; }
    // the shell is kept or runs in tmux: the work lives on, so the pane attaches again by itself for ten minutes, with growing pauses, then the Reconnect button
    p.dropped = isDrop(state, i || {});
    const plan = p.everConnected ? p.reattach.next({ keep: p.keep || !!p.view.kept, state, info: i || {}, intentional: p.intentional, canAsk: !!spec.ask && !p.view.kept }) : null;
    if (plan) {
      p.reconnecting = true; paneHide(p); p.wait.hidden = false;
      p.retryTimer = setTimeout(() => tryAgain(p), plan.delay);
      return;
    }
    p.wait.hidden = true; p.reconnecting = false;
    // a kept shell is attached again, else a new one starts
    const again = { label: t('app.reconnect'), run: () => { if (p.view?.kept) { p.reattach.reset(); return tryAgain(p); } p.login = { password: undefined, username: undefined }; beginPane(p); }, primary: true };
    const allow = i && i.code === OWN_NETWORK ? allowButton(spec, (x) => note(x, 6000), () => beginPane(p)) : [];
    paneMsg(p, i && i.message ? i.message : t('rs.js.ended'), [...allow, again, ...(panes.size > 1 ? [{ label: t('rs.js.tab_close'), run: () => closePane(p.id) }] : [back()])]);
  }

  function askPane(p, error) {
    loginForm(frame, { kind: 'ssh', user: p.login.username ?? spec.user, error, withUser: true,
      onSubmit: (v) => { p.login = { password: v.password, username: v.username || undefined }; beginPane(p); }, onCancel: () => (panes.size > 1 ? closePane(p.id) : end()) });
  }
  const back = () => ({ label: t('rs.js.back'), run: () => toConnections() });
  /** "Reconnect": ends the connection of the pane in front and opens a new one (a connection that asks each time asks again). */
  function reconnect() {
    const p = focusPane(); if (!p) return;
    rows.releaseMods(); p.reattach.reset(); p.everConnected = false; p.reconnecting = false;
    p.login = { password: undefined, username: undefined };
    beginPane(p);
  }
  /** "Disconnect": every pane ends; the Reconnect button starts one new shell. */
  function end() {
    for (const id of [...panes.keys()]) dropPane(id);
    if (host) { host.close(window); return; }
    layout = newTabs('p0'); seq = 1;       // a fresh start: the first shell attaches to its own session again
    const p = makePane('p0'); render();
    rows.releaseMods(); agentBar.stop(); toldUp = false; desk.ended();
    frame.message(t('rs.js.ended'), [{ label: t('app.reconnect'), run: () => { p.login = { password: undefined, username: undefined }; beginPane(p); }, primary: true }, back()]);
  }
  if (host) {
    inBack = !host.attach(window, { front(on) { inBack = !on; if (on) { grab.take(); render(); if (view && (!phone || hasKeys())) view.focus(); } else { rows.releaseMods(); if (document.activeElement) document.activeElement.blur(); } }, end: () => end() });
    setInterval(() => host.line(window, ![...panes.values()].some((p) => p.dropped)), 1000);
  }
  addEventListener('pagehide', () => { rows.releaseMods(); for (const p of panes.values()) { p.wasUp = !!p.view && (p.view.connected || p.dropped); p.intentional = true; stopTries(p); if (p.view) p.view.disconnect(); } });          // the socket only: the server keeps the shell
  // a page taken out of the back/forward cache: its lines are gone, so they are reported as dropped (tmux attaches again, else the Reconnect button)
  addEventListener('pageshow', (e) => { if (!e.persisted) return; for (const p of panes.values()) { p.intentional = false; if (p.wasUp && p.view) p.view.drop('hidden'); } });
  /* the shells that wait for this connection: the own ones come back by themselves (more than one as tabs), another device's is offered (kept-take.js). One that somebody is looking at stays where it is. */
  async function start() {
    const first = makePane('p0'); render();
    let taken = null, reloaded = false;
    if (!isExtra(location.search)) {
      try { reloaded = sessionStorage.getItem('rs.here.' + spec.id) === '1'; } catch { /* asked instead */ }
      let waiting = [];
      const ask = async (method, path, body) => {
        const got = await door(method, path, body);
        if (method !== 'GET' || !got.ok) return got;
        waiting = keptItems(got.data);
        return { ...got, data: { sessions: got.data.sessions.filter((k) => k.unwatchedSince || (k.own && reloaded)) } };
      };
      await offerKept({ door: ask, connId: spec.id, failedText: t('rs.js.kept_failed'), reloaded, sleep: (ms) => new Promise((r) => setTimeout(r, ms)), say: (x) => note(x, 4000),
        open: (ticket, id) => { taken = { ticket, id }; },
        ask: (c) => new Promise((res) => frame.message(t('rs.js.kept_text', { device: c.item.device || '?', n: minutesSince(c.item.since, Date.now()) }), [{ label: t('rs.js.kept_take'), primary: true, run: () => { frame.hideMessage(); res('take'); } }, { label: t('rs.js.kept_new'), run: () => { frame.hideMessage(); res('new'); } }])) });
      if (!taken) return beginPane(first);
      // in the order they were opened; the one already taken brings its ticket
      const mine = waiting.filter((k) => k.id === taken.id || (k.own && k.unwatchedSince)).sort((a, b) => a.since - b.since);
      let used = false;
      for (const k of mine) {
        if (used && !canAddTab(layout)) break;
        const r = k.id === taken.id ? null : await door('POST', '/api/remote/kept/take', { id: k.id, confirm: false });
        const ticket = r ? r.ok && r.data?.ticket : taken.ticket;
        if (!ticket) continue;
        let p = first;
        if (used) { p = makePane('p' + seq++); layout.tabs.push({ tree: leaf(p.id), focus: p.id }); layout.current = layout.tabs.length - 1; render(); }
        used = true;
        beginPane(p, ticket);
      }
      return;
    }
    beginPane(first);
  }
  start();
}
