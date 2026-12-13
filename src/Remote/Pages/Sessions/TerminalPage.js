/* =====================================================================
 * The terminal of an SSH session (PAGE-01: a terminal is script by nature). The server wrote the element .rs-session with the facts this script begins with; the terminal itself (xterm.js, the socket, the
 * one-time ticket, the warning about a host key that changed) is TerminalView, moved from JulOS (terminal.js). This file is the page's own: it builds the same frame as the picture session (docs/DECISIONS.md 20):
 * the same top band, bottom band, key rows and menu (session-frame.js, pc-bars.js, phone-bars.js, key-rows.js, clip-sheet.js, agent-bar.js); only the picture area differs (the terminal).
 * The login is typed here when the connection asks each time and is sent once with the ticket; it is never stored.
 * ===================================================================== */
import { t, fmtNumber } from './i18n.js';
import { inDeskWindow, readDeskPage, deskTitle } from './desk-open.js';
import { readSpec, loginForm, newSid, door } from './session-core.js';
import { buildSessionFrame, createSheet } from './session-frame.js';
import { TerminalView } from './terminal.js';
import { readDeviceText, copyToDevice } from './clipperm.js';
import { createUploader } from './term-upload.js';
import { coverPage } from './cover.js';
import { createInfo } from './info-bar.js';
import { connLevel, connText } from './info.js';
import { buildComputerBars } from './pc-bars.js';
import { buildPhoneBars } from './phone-bars.js';
import { buildClipSheet } from './clip-sheet.js';
import { KeyRows } from './key-rows.js';
import { createAgentBar } from './agent-bar.js';
import { followLayout } from './layout-follow.js';
import { MEDIA_QUERY, isPhone } from './vault-phone-logic.js';
import { Reattach } from './reattach.js';
import { findLastUrl, bufferLines } from './terminal-url.js';

const root = document.querySelector('.rs-session');
if (root) TerminalSession(root);

function TerminalSession(rootEl) {
  const spec = readSpec(rootEl);
  deskTitle(spec.name);       // the window of the desk is named like the connection (decision 21); the shell title is added when it changes
  const layoutQuery = matchMedia(MEDIA_QUERY);
  let phone = isPhone(layoutQuery);              // the layout now: it follows the width and a turn of the device (relayout below)
  const frame = buildSessionFrame(rootEl, { phone });
  // like the desktop session: the session fills the whole viewport and the page behind it takes no focus (faults 10 and 17)
  rootEl.classList.add('rs-full', 'rs2');
  rootEl.classList.toggle('rs-phone', phone); rootEl.classList.toggle('rs-pc', !phone);
  const cover = coverPage(rootEl);
  addEventListener('pagehide', () => cover.release()); addEventListener('pageshow', (e) => { if (e.persisted) cover.cover(); });
  const sid = newSid();
  let vault = null, looksLikePrompt = null, promptTimer = 0, promptOn = false, openVault = null;
  const reattach = new Reattach();
  let keep = false, intentional = false, retryTimer = 0, retryText = '';       // keep: the session runs in tmux (the server said so), so a drop is reattached by itself (reattach.js)
  let view = null, login = { password: undefined, username: undefined }, everConnected = false, reconnecting = false, reconnectedAt = 0;
  const hasVault = !!rootEl.dataset.vault;
  const info = createInfo({ phone });

  /** A short note goes to the message line of the top band (nothing lies over the terminal). */
  const note = (text, ms) => frame.msg.say(text, ms);
  const fullscreen = () => { if (document.fullscreenElement) document.exitFullscreen(); else if (rootEl.requestFullscreen) rootEl.requestFullscreen().catch(() => {}); };
  const zoom = (d) => { if (view) view.zoom(d); };

  /* the keys of a phone: the bottom row and the grid (key-rows.js), the same as the desktop's, sending terminal keys */
  const rows = new KeyRows({
    kind: 'terminal', connId: spec.id, say: note,
    down: (sym) => { if (view) view.sendKeyEvent(true, sym); }, up: (sym) => { if (view) view.sendKeyEvent(false, sym); },
    actions: {
      keyboard: () => { if (view) view.focusInput(); },
      pastetext: async () => { if (!view || !view.ready) return; const text = await readDeviceText({ onHint: note }); if (text) view.paste(text); view.focus(); },
      clip: () => toggleClip(),
      menu: () => ui.toggleMenu && ui.toggleMenu(),
      rows: () => rows.setExpanded(!rows.expanded),
      zoomin: () => zoom(1), zoomout: () => zoom(-1),
      sendfile: () => { if (view) view.pickFiles(); }, fullscreen,
    },
  });
  rows.onToggle = () => frame.syncBand();

  const agentBar = createAgentBar({ spec, phone: () => phone, info, connected: () => !!view && view.connected, ui: () => ui });
  /** Copy and paste are rows of the menu (PC: View menu, phone: the sheet), not only the keys and the context menu of the terminal. */
  const edit = {
    has: () => !!view && !!view.getSelection(),
    copy: async () => { if (!view) return; if (!view.getSelection()) return note(t('rs.js.clip_selected_none')); await view.copy(); view.focus(); },
    paste: async () => { if (view && view.ready) { await view.pasteFromClipboard(); view.focus(); } },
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
  const common = { t, kind: 'ssh', machine: !!spec.machine, info, vault: hasVault ? () => { if (openVault) openVault(); } : null, reconnect: () => reconnect(), fullscreen, end: () => end(), openUrl, font, taskbar: agentBar.taskbar, settings: { rows: () => [] }, edit };
  // the same band as a picture's (pc-bars.js), with the content of a terminal: its keys, its combinations, the font and the search (session-parts.js)
  const buildBands = () => (phone
    ? buildPhoneBars(frame, { ...common, rows })
    : buildComputerBars(frame, { ...common, name: spec.name, inDesk: inDeskWindow(readDeskPage()), rows, back: () => { location.href = '/connections'; }, clip: { toggle: () => toggleClip() }, view: { font, edit }, sound: { rows: () => [] } }));
  let ui = buildBands();
  ui.renderWindows([], { available: false });          // no agent known yet: no taskbar

  /* the clipboard sheet: the selection of the terminal, text to the terminal, a file */
  const clipSheet = createSheet(frame, { title: t('rs.js.clipboard'), cls: 'sheet-clip', persist: true, onClose: () => { if (ui.setClipOpen) ui.setClipOpen(false); } });
  const clip = buildClipSheet({
    t, sheet: clipSheet, say: note,
    labels: { last: 'rs.js.clip_selected', none: 'rs.js.clip_selected_none' },
    machineText: () => (view ? view.getSelection() : ''), copyToDevice,
    sendText: (text) => { if (!text) return 'empty'; if (!view || !view.connected) return 'offline'; view.paste(text); return 'sent'; },
    typeText: async (text) => { if (!view || !view.connected) return false; view.sendText(text); return true; },
    pickPhoto: null, pickFiles: () => { if (view) view.pickFiles(); },
  });
  function toggleClip() {
    if (clipSheet.isOpen()) return clipSheet.close();
    clip.open();
    if (!phone && ui.clipAnchor) { const r = ui.clipAnchor.getBoundingClientRect(); clipSheet.node.style.left = Math.max(4, Math.min(r.left, innerWidth - 410)) + 'px'; ui.setClipOpen(true); }
  }

  /** The vault (Vaultwarden): the anchor sits in the top band and "Password from the vault" in the menu opens it; a password is typed as the UTF-8 bytes of the text, which the shell takes as it is. */
  async function mountTheVault(button) {
    const d = rootEl.dataset;
    const { mountVault } = await import('./vault-ui.js');
    const { typedText } = await import('./vault-type.js');      // the shell takes bytes as they come: only text that is typed whole and without control characters goes in
    ({ looksLikePasswordPrompt: looksLikePrompt } = await import('./vault-phone-logic.js'));
    vault = mountVault({
      root: rootEl, button, stage: frame.stage, stripMode: 'prompt',
      config: { origin: d.vault, host: d.host || '', port: Number(d.port) || 0, kind: 'ssh', user: spec.user, itemId: d.vaultItem || '', name: spec.name },
      target: { connected: () => !!view && view.connected, type: async (text) => { if (!view || !view.connected) return false; const typed = typedText(text); if (typed === null) throw Object.assign(new Error('type_invalid'), { code: 'vault.type_invalid' }); view.sendText(typed); return true; }, focus: () => { if (view) view.focus(); } },
      remember: async (id) => (await door('POST', '/api/remote/vault-item', { connection: spec.id, item: id || '' })).ok,
    });
    openVault = () => button.click();
  }
  if (hasVault) mountTheVault(ui.vaultAnchor);

  /** After the output of the host settles: does the cursor's line ask for a password? Then the vault's row of pills comes up on a phone. Only the answer yes or no is kept; the text is never stored or logged. */
  function watchPrompt() {
    if (!vault || !looksLikePrompt) return;
    clearTimeout(promptTimer);
    promptTimer = setTimeout(() => {
      const on = !!view && looksLikePrompt(view.cursorLine());
      if (on && !promptOn) vault.prompt();
      promptOn = on;
    }, 150);
  }

  /* the info: the dot and the latency every second (no frame rate: there is no picture; the machine's load comes from the agent poll) */
  function updateInfo() {
    const now = Date.now(), connected = !!view && view.connected;
    const level = connLevel({ connected, reconnecting, ms: connected ? view.rtt : null, reconnectedAt, now });
    info.setConn(level, connText({ fps: 0, ms: connected ? view.rtt : null, kbps: 0 }, (n) => fmtNumber(n, 1), { phone: phone, terminal: true }));
    info.tick(now);
  }
  setInterval(() => { if (!document.hidden) updateInfo(); }, 1000); updateInfo();

  /** The phone test changed (the window made wider or narrower, the device turned): the bands are built again for the other layout on the same stage; the terminal and its connection stay. */
  function relayout(next) {
    phone = next;
    if (ui.pop) ui.pop.close();
    rootEl.classList.toggle('rs-phone', phone); rootEl.classList.toggle('rs-pc', !phone);
    info.setPhone(phone);
    frame.reset(phone);
    const anchor = hasVault ? ui.vaultAnchor : null;
    ui = buildBands();
    if (anchor) { ui.vaultAnchor.replaceWith(anchor); ui.vaultAnchor = anchor; }
    ui.renderWindows([], { available: false });
    agentBar.redraw(); updateInfo(); frame.syncBand();
  }
  followLayout(layoutQuery, relayout);

  const uploader = createUploader({ get view() { return view; }, say: note });

  function start({ quiet = false } = {}) {
    clearTimeout(retryTimer); intentional = false;
    if (spec.ask && login.password === undefined) return ask('');
    frame.hideMessage();
    if (view) { view.destroy(); view = null; }
    agentBar.stop();
    frame.msg.hold('conn', retryText || t('rs.js.connecting'));
    if (!quiet) frame.message(t('rs.js.connecting'), [{ label: t('rs.js.cancel'), run: () => end() }], true);       // over the terminal until it is connected (fault 3); a reattach is quiet: tmux draws the screen again
    view = new TerminalView({
      conn: { id: spec.id, name: spec.name, kind: spec.kind, program: spec.program, workDir: spec.workDir }, sid, container: frame.stage, password: login.password, username: login.username, externalKeyboard: false, onOutput: watchPrompt, onFiles: (files, o) => uploader.upload(files, o), onFileResult: (i) => uploader.results(i),
      onNote: (text, ms) => note(text, ms), onKeyUsed: () => rows.sticky.consume(),
      onState: onState, onTitle: (text) => { if (text) { document.title = text + ' · ' + spec.name; deskTitle(spec.name + ' · ' + text); } }, onAuthExpired: () => frame.message(t('rs.js.session_ended'), [back()]),
    });
    login.password = undefined;       // the view holds it for this one try; a retry asks again
    view.connect();
  }

  function onState(state, i) {
    if (state === 'connected') {
      if (everConnected) reconnectedAt = Date.now();
      everConnected = true; reconnecting = false;
      keep = !!i && i.keep === 'tmux'; reattach.reset(); retryText = '';
      frame.msg.release('conn'); frame.hideMessage();
      if (i && i.fingerprint) note(t('rs.js.host_key') + ' ' + i.fingerprint, 6000);
      view.focus(); agentBar.start(); return;
    }
    if (state === 'connecting') { reconnecting = everConnected; frame.msg.hold('conn', retryText || t('rs.js.connecting')); return; }
    if (i && i.dialog) { frame.hideMessage(); return; }           // the host-key warning of the view is on the screen (the waiting box must not lie over it)
    frame.msg.release('conn'); rows.releaseMods(); agentBar.stop();
    // the session runs in tmux: the work lives on, so the page attaches again by itself, a few tries with growing pauses, then the Reconnect button
    const plan = everConnected ? reattach.next({ keep, state, info: i || {}, intentional, canAsk: !!spec.ask }) : null;
    if (plan) {
      retryText = t('rs.js.reattaching', { n: plan.n, max: plan.max });
      frame.msg.hold('conn', retryText); reconnecting = true;
      clearTimeout(retryTimer); retryTimer = setTimeout(() => { if (!intentional) start({ quiet: true }); }, plan.delay);
      return;
    }
    retryText = '';
    frame.message(i && i.message ? i.message : t('rs.js.ended'), [{ label: t('app.reconnect'), run: () => { login = { password: undefined, username: undefined }; start(); }, primary: true }, back()]);
  }

  function ask(error) {
    loginForm(frame, { kind: 'ssh', user: login.username ?? spec.user, error, withUser: true,
      onSubmit: (v) => { login = { password: v.password, username: v.username || undefined }; start(); }, onCancel: () => end() });
  }
  const back = () => ({ label: t('rs.js.back'), run: () => { location.href = '/connections'; } });
  /** "Reconnect": ends this connection and opens a new one (a connection that asks each time asks again). */
  function reconnect() {
    rows.releaseMods(); reattach.reset(); retryText = ''; everConnected = false; reconnecting = false;
    login = { password: undefined, username: undefined };
    start();
  }
  function end() {
    intentional = true; clearTimeout(retryTimer); retryText = '';
    if (view) { view.disconnect(); view.destroy(); view = null; }
    rows.releaseMods(); agentBar.stop(); reconnecting = false; frame.msg.release('conn');
    frame.message(t('rs.js.ended'), [{ label: t('app.reconnect'), run: () => { login = { password: undefined, username: undefined }; start(); }, primary: true }, back()]);
  }
  addEventListener('pagehide', () => { intentional = true; clearTimeout(retryTimer); rows.releaseMods(); if (view) view.disconnect(); });
  start();
}
