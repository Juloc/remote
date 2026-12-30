/* =====================================================================
 * The picture of an RDP or VNC session (PAGE-01: a remote picture is script by nature). The server wrote the element .rs-session with the facts this script begins with (id, kind, whether a login is typed here);
 * everything else comes from the doors of the app: POST /api/remote/ticket gives the one-time ticket (the login stays on the server), the WebSocket /api/remote/screen carries the picture. The engine and the
 * protocol are moved from JulOS (stream.js and its modules); this file is the page's own, written new: the frame, the toolbar, the keyboard and the ways a session ends.
 * ===================================================================== */
import { t, tk, getLang } from './i18n.js';
import { inDeskWindow, readDeskPage, deskTitle } from './desk-open.js';
import { createDeskLink } from './desk-link.js';
import { otherSessions, sessionList } from './session-peers.js';
import { el, sleep, allowButton, OWN_NETWORK, readSpec, postTicket, loginForm, trustWarning, newSid, door } from './session-core.js';
import { buildSessionFrame, keepPageSize } from './session-frame.js';
import { cursorInfo, watchForTextField } from './cursor-info.js';
import { fitPicture, toRemote } from './fit.js';
import { SizeGate, waitsForFirstFrame, remoteSize, loadK, saveK, defaultK, clampK, zoomPercent, stepK, kForPercent, loadQuality, saveQuality, LastArea, Pull, SizeWait, KEEPS_AFTER_MS, SETTLE_MS, sameArea, keepsItsSize, tookSize, seenPart, viewSize, ViewReport, ticketRequest } from './sizegate.js';
import { StatusBar } from './statusbar.js';
import { VOLUMES, volumeToGain, loadVolume, saveVolume } from './session-parts.js';
import { KB_SETTLE_MS, StageBase, effectiveStage, panOffset, panDrag, normalizeKbMode } from './kbpan.js';
import { settingsOf, patchOf, needsReconnect, resolutionEntries, RESOLUTIONS } from './session-settings.js';
import { createAgentBar } from './agent-bar.js';
import { fitFor, loadFitOn, saveFitOn } from './key-sets.js';
import { panelFromWorkarea } from './remote-apps.js';
import { normalizeTb, vmSize } from './taskbar-geom.js';
import { StreamClient } from './stream.js';
import { MouseInput } from './mouse.js';
import { KS, charKeysym, parseChord } from './keys-shortcuts.js';
import { createInfo } from './info-bar.js';
import { connLevel, connText } from './info.js';
import { buildComputerBars } from './pc-bar.js';
import { rates } from './bar-handlers.js';
import { createStill } from './still.js';
import { buildPhoneBars } from './phone-bars.js';
import { createPictureMap } from './phone-map.js';
import { linkNumbers } from './session-actions.js';
import { createClipboard } from './clip-page.js';
import { topLevel } from './clip-incoming.js';
import { createSidePanel } from './side-panel.js';
import { Resume } from './resume.js';
import { normalizeQuality, QUALITIES } from './perf.js';
import { fmtNumber } from './i18n.js';
import { readDeviceText, copyToDevice } from './clipperm.js';
import { createIncoming } from './clip-incoming.js';
import { deviceNow, pngFromBytes, saveBlob, signatureOf, startDownload, writeImage } from './clip-device.js';
import { ClipOrder, EarlyWrite, copies, fileSig, itemSig, sameClip, textSig } from './clip-order.js';
import { createFilePeer, newerElsewhere } from './clip-files.js';
import { createFilesPanel } from './files-panel.js';
import { serverMsg } from './i18n-errors.js';
import { KbSync } from './kb-input.js';
import { loginStep, isLoginError, asksUser } from './login.js';
import { attachTouch } from './touch-session.js';
import { KeyRows, syncKeys } from './key-rows.js';
import { createSender } from './remote-send.js';
import { loadAutoPaste, saveAutoPaste } from './photo-paste.js';
import { filesFromTransfer, planSend } from './clip-send.js';
import { dropZone } from './file-drag.js';
import { coverPage } from './cover.js';
import { followLayout, hasKeys, inPhoneShell, layoutQueryOf } from './layout-follow.js';
import { createLoginKeeper } from './login-keep.js';
import { MEDIA_QUERY, isPhone } from './vault-phone-logic.js';
import { createKeyLock } from './kb-lock.js';
import { createKeyGrab, browserKey, inTab, outRows } from './keys-grab.js';
import { INPUT_MODE_TEXT, normalizeInputMode, fieldOf, loadInputMode, saveInputMode, loadAutoKb, saveAutoKb, kbValue, setKbValue } from './kb-mode.js';
import { createDiagSheet } from './diag-sheet.js';
import { audioLines, micPermission } from './audiodiag.js';
import { MicKeeper } from './mic-keeper.js';
import { ClipDiag } from './clipdiag.js';
import { browserKind, queryState } from './clipperm.js';
import { openExtra, isExtra } from './extra-session.js';
import { popUrl, isOwn, popFeatures, watchWindow } from './popout.js';
import { offerKept, minutesSince } from './kept-take.js';
import { PasteGate, classifyPaste } from './pc-paste.js';
import { PcKeys } from './pc-keys.js';
import { followVisibleArea } from './phone-area.js';
import { followFullScreen } from './full-picture.js';
import { tabHost, tabKey } from '../c/FrameTabsHost.js';

const ERROR_TEXT = { 513: tk('app.err513'), 514: tk('app.err514'), 515: tk('app.err515'), 519: tk('app.err519'), 520: tk('app.err520'), 521: tk('app.err521'), 522: tk('app.err522'), 769: tk('app.err769'), 770: tk('app.err770'), 777: tk('app.err777'), 778: tk('app.err778'), 779: tk('app.err779') };
/** Pauses before a new session is made by itself after a line that was gone longer than the server keeps a session. */
const FRESH_WAITS = [1000, 4000, 10000];
/** What the server sends as the reason when another connection took the session (RdpErrorInfo.TakenOver). */
const TAKEN_OVER = 'Another connection took over this session.';
const NAMED = { Enter: KS.enter, Backspace: KS.backspace, Tab: KS.tab, Escape: KS.esc, ArrowLeft: KS.left, ArrowRight: KS.right, ArrowUp: KS.up, ArrowDown: KS.down, Delete: KS.delete, Home: KS.home, End: KS.end, PageUp: KS.pageup, PageDown: KS.pagedown, Insert: KS.insert, ContextMenu: KS.menu, PrintScreen: KS.print, BrowserBack: 0x1008ff26, BrowserForward: 0x1008ff27, BrowserRefresh: 0x1008ff29, BrowserHome: 0x1008ff18 };
for (let i = 1; i <= 12; i++) NAMED['F' + i] = KS['f' + i];

const root = document.querySelector('.rs-session');
if (root) RemoteSession(root);

function RemoteSession(rootEl) {
  const spec = readSpec(rootEl);
  deskTitle(spec.name);       // the window of the desk is named like the connection (decision 21)
  const layoutQuery = matchMedia(layoutQueryOf(MEDIA_QUERY, inDeskWindow(readDeskPage())));
  let phone = isPhone(layoutQuery);              // the layout now: it follows the width and a turn of the device (relayout below)
  const frame = buildSessionFrame(rootEl, { phone }); keepPageSize();
  const host = tabHost();                      // the page of tabs around this one (docs/PLAN-TABS.md), or null
  let inBack = false;                          // another tab is in front: this one pauses its picture and is silent, but stays connected
  const unseen = () => document.hidden || inBack;
  const sid = newSid();
  const resume = new Resume();
  const keys = new PcKeys({ named: NAMED, send: (down, sym) => { if (client) client.sendKeyEvent(down, sym); } });          // the keyboard of a computer
  const order = new ClipOrder(), early = new EarlyWrite(), pasteGate = new PasteGate();          // which side holds the newest copy; a copy begun by its key; whether the machine took what this device sent
  const kbSync = new KbSync();
  let client = null, display = null, mouse = null, scale = 1, fixed = null;
  let cutTb = null;       // the machine's own panel cut out of the picture (a computer)
  let k = 1, lastSent = { w: 0, h: 0 }, gate = new SizeGate({ settleMs: SETTLE_MS }), connectedAt = 0, frameSeen = false, fixedAsked = false, followed = false;
  let login = { password: undefined, username: undefined, domain: undefined };
  const spentLogin = createLoginKeeper();      // the typed login after the ticket took it: given back when the ticket ends in a certificate question (800 to 802), so it is typed once
  let wantSound = spec.sound;          // what the person chose last; kept in the connection
  let everConnected = false, intentional = false, fatal = false, loginTries = 0, acceptCert = null, forgetCert = null, quality = 'auto', retryTimer = 0, generation = 0;
  const clipDiag = new ClipDiag();
  let startedAt = 0, lostForGood = false, freshTries = 0;          // when the last try began; the kept session is gone and nobody tries any more; how often a new one was tried
  let keptAsked = false, reconnecting = false, reconnectedAt = 0;
  const touch = attachTouch({ onClicked: () => rows.used(), panBy: (dy) => panBy(dy), getK: () => k, setK: (v) => setK(v), resetK: () => setK(defaultK({ fine: fine(), wide: fine() })), stage: frame.stage, view: frame.view, getClient: () => client, getDisplay: () => display, onTap: (a) => { if (a && a.where === 'pointer') focusY = touch.pointerY() ?? focusY; else if (display && a && Number.isFinite(a.y)) focusY = a.y - display.getElement().getBoundingClientRect().top;          /* what must stay in sight above the keyboard is where the click goes: a touchpad's finger says nothing about it */ if (firstTap()) return; textFieldTapped(); }, onPointer: (y) => { focusY = y; applyPan(); }, say: (text) => note(text), onView: () => { shown.schedule(); pictureMap?.draw(); } });
  let filesPanel = null;     // the menu "Files" (files-panel.js)
  let transfer = null;       // what is on the way to the machine: { text, share, cancel }
  let grabbed = false;       // the session has the keys (keys-grab.js)
  let pictureMap = null, tapped = false, last = null;          // the small map of a zoomed picture; the first tap opens the keyboard; the last reading of the line
  /** "The keyboard is open from the start" (the plan): a browser lets a page open it only inside a touch, so the first tap on the picture does. */
  function firstTap() { if (tapped || !phone) return false; tapped = true; if (!autoKb || kbShown()) return false; openKeyboard(); return true; }
  let autoPaste = loadAutoPaste();       // a photo is pasted on the machine at once after it went there (0.37): kept on this device
  const sender = createSender({ getClient: () => client, say: (text, ms) => note(text, ms), autoPaste: () => autoPaste, pasteKey: (since, byKey) => pasteWhenTaken(byKey, since), progress: (text, cancel, share) => { transfer = text === null ? null : { text, cancel: cancel && cancel.run, share }; if (text === null) frame.msg.release('xfer'); else frame.msg.hold('xfer', text, cancel); ui.refresh?.(); filesPanel?.clipping(transfer); }, sent: (file) => clipboard.wire.deviceImage(file), lost: () => order.failed(),
    goes: async (what) => order.sent(what.picture ? await signatureOf(what.picture) : itemSig(what.files)) });
  /* what the machine copied besides text: a picture, files (clip-incoming.js), shown in the clipboard sheet; the state lives here, so it outlives a reconnect */
  const incoming = createIncoming({
    getClient: () => client, say: (text, ms) => note(text, ms), refresh: () => clipboard.sheet.refresh(),
    keep: (item) => (item.kind === 'image' ? clipboard.wire.machineImage(item.blob) : clipboard.wire.machineFiles(item.list, item.batch).then(async (e) => {
      const d = e && await deviceNow(textSig);          // what this device held then is older than these files, on whatever computer it is pasted
      if (d && d.sig) filePeer.offered(e.id, d.sig);
    })),
    offer: (text, act) => offerLine(text, act),
    progress: (text, cancel) => (text === null ? frame.msg.release('xfer') : frame.msg.hold('xfer', text, cancel)),
    convert: pngFromBytes, startDownload, saveBlob, writeImage: async (blob) => { await writeImage(blob); order.delivered(await signatureOf(blob)); },
    fresh: async (blob) => order.machineCopied(await signatureOf(blob)) === 'new', moved: async () => { const d = await deviceNow(textSig); return d ? order.look(d.sig) : 'unknown'; },
    writeText: async (text) => { const r = await copyToDevice(text); if (r.ok) order.delivered(textSig(text)); return r; },
    objectUrl: (blob) => URL.createObjectURL(blob), revoke: (url) => URL.revokeObjectURL(url), focused: () => document.hasFocus(),
  });
  let cursor = { ibeam: false }, stopWatch = null;

  const wsUrl = () => (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/api/remote/screen';
  const fine = () => { try { return matchMedia('(pointer: fine)').matches && screen.width >= 1000; } catch { return false; } };
  k = loadK(localStorage, spec.id, defaultK({ fine: fine(), wide: fine() }));      // remote pixels per screen pixel, kept per connection
  quality = loadQuality(localStorage, spec.id, normalizeQuality);
  // the size to ask for: the stage (layout size) x devicePixelRatio x k; a fixed resolution is exactly that, after every change of the window
  const stageSize = () => { const f = fixed || parseSize(spec.resolution); const st = stageDims(); return f || vmSize(remoteSize({ stage: st, dpr: devicePixelRatio || 1, k }), cutTb); };
  /* the on-screen keyboard of a phone (kbpan.js, as in JulOS 0.37): "pan" keeps the picture's size while the keyboard covers part of the stage and moves the picture so that the tapped place stays in view; "follow" lets the machine's resolution follow the smaller stage */
  const stageBase = new StageBase();
  let kbMode = normalizeKbMode((() => { try { return localStorage.getItem('rs.kbmode'); } catch { return null; } })()), panOff = 0, focusY = null;
  let area = null;                           // what a phone still shows while its keyboard is open (phone-area.js)
  const kbOpen = () => document.activeElement === kbInput || !!(area && area.open());          // also while another field has it: the machine keeps its size, whoever is typing
  const stageArea = new LastArea();          // a minimised window has no size: the last real one goes on
  const stageDims = () => { const cur = stageArea.of({ w: frame.stage.offsetWidth, h: frame.stage.offsetHeight }); if (!phone) return cur; stageBase.note(cur.w, cur.h, { kbOpen: kbOpen() }); return effectiveStage(kbMode, kbOpen(), cur, stageBase.size()); };
  function applyPan() {
    if (!phone || !display) return;
    const dims = stageDims(), viewH = frame.stage.offsetHeight;
    panOff = kbMode === 'pan' && kbOpen() ? panOffset({ contentH: dims.h, viewH, focusY, current: panOff }) : 0;
    frame.view.style.translate = panOff ? '0 ' + (-panOff) + 'px' : '';
  }
  /** Fingers move the picture while the keyboard is open; returns which part of the way is left for the machine. */
  function panBy(dy) {
    if (!phone || kbMode !== 'pan' || !kbOpen()) return 1;
    const r = panDrag(panOff, stageDims().h - frame.stage.offsetHeight, dy);
    panOff = r.offset; focusY = null; frame.view.style.translate = panOff ? '0 ' + (-panOff) + 'px' : '';
    return r.rest / dy;
  }
  let kbTimer = 0;
  const kbChanged = () => { if (ui && ui.typing) ui.typing(kbShown()); clearTimeout(kbTimer); kbTimer = setTimeout(() => { fit(); applyPan(); scheduleSize(); }, KB_SETTLE_MS); };
  const parseSize = (s) => { const m = /^(\d+)x(\d+)$/.exec(s || ''); return m ? { w: +m[1], h: +m[2] } : null; };
  // how much of the picture is wanted (window x zoom): the server makes a machine that keeps its size smaller for it (docs/DECISIONS.md, 34)
  const shown = new ViewReport(
    () => (client && client.connected && !unseen() ? { ...viewSize({ stage: stageDims(), dpr: devicePixelRatio || 1, k, zoom: touch.zoom(), pinned: ownSize(), vm: (s) => vmSize(s, cutTb) }), part: display ? seenPart(display.getElement().getBoundingClientRect(), frame.stage.getBoundingClientRect()) : null } : null),
    (v) => client.sendView(v.w, v.h, v.part));

  /* ---------- the bands: a top band, the picture, a bottom band (nothing lasting over the picture) ---------- */
  rootEl.classList.add('full-window', 'rs2');
  rootEl.classList.toggle('rs-phone', phone); rootEl.classList.toggle('rs-pc', !phone);
  const cover = coverPage(rootEl);                           // the page behind (top bar, bottom navigation) takes no focus while the session covers it (fault 17)
  addEventListener('pagehide', () => cover.release()); addEventListener('pageshow', (e) => { if (e.persisted) cover.cover(); });
  const info = createInfo({ phone });
  const hasVault = !!rootEl.dataset.vault;
  let openVault = null;                                     // set when the vault is mounted
  const fullscreen = () => { if (document.fullscreenElement) document.exitFullscreen(); else if (rootEl.requestFullscreen) rootEl.requestFullscreen().catch(() => {}); };
  followFullScreen({ root: rootEl, frame, active: () => !phone, onChange: (on) => { desk.full(on); if (on) note(t('rs.js.full_hint'), 4000); }, onTop: (on) => grab.bar(on) });
  /* the lock of the system keys in full screen, for as long as the session has the keys (kb-lock.js): this page, the page of tabs around it, or the desk */
  const deskPage = readDeskPage(), framedByDesk = inDeskWindow(deskPage);
  const lock = createKeyLock({ doc: document, nav: host ? window.parent.navigator : navigator, desk: framedByDesk ? { win: window, origin: deskPage.deskOrigin } : null, say: (text) => { if (text) note(text, 6000); }, texts: { locked: t('rs.js.kblock_on'), unavailable: t('rs.js.kblock_off') } });
  const soundOn = () => !!(client && client.audio && client.audio.wanted);
  // a machine that keeps its own size takes no other resolution: there the buttons enlarge the picture itself (phone), and the display zoom is off as with a fixed resolution
  const ownSize = () => !!(fixed || spec.resolution) || (!!display && keepsItsSize({ pic: { w: display.getWidth(), h: display.getHeight() }, asked: lastSent, since: Date.now() - Math.max(gate.lastSendAt, connectedAt) }));
  const zoom = { step: (dir) => { if (!(phone && ownSize() && touch.stepView(dir))) setK(stepK(k, dir)); }, fit: () => setK(defaultK({ fine: fine(), wide: fine() })) };
  const diagAudio = createDiagSheet(frame, { title: t('rs.js.diag_audio'), close: t('rs.js.diag_close'), lines: async () => audioLines({ audio: client && client.audio, vnc: spec.kind === 'vnc', secure: window.isSecureContext !== false, micPerm: await micPermission(), kind: browserKind() }) });
  const diagClip = createDiagSheet(frame, { title: t('rs.js.diag_clip'), close: t('rs.js.diag_close'), lines: async () => clipDiag.lines({ perm: await queryState(), kind: browserKind() }) });
  const own = isOwn(location.search);                          // this page is the window of a session (popout.js)
  let popped = null, stopPopWatch = null, autoTake = own;
  const common = { t, own, notes: spec.notes, elsewhere: () => elsewhere(), keyOuts: () => outRows(grab, t), popOut: () => popOut(), pinBack: () => { if (client) client.disconnect(true); window.close(); }, diag: { audio: () => { if (ui.pop) ui.pop.close(); diagAudio.toggle(); }, clip: () => { if (ui.pop) ui.pop.close(); diagClip.toggle(); } }, micStop: () => toggleMic(), kind: spec.kind, machine: !!spec.machine, info, extra: () => { if (openExtra({ win: window, pathname: location.pathname, name: spec.name, inDesk: inDeskWindow(readDeskPage()) }) === 'blocked') note(t('rs.js.extra_blocked'), 4000); }, vault: hasVault ? () => { if (openVault) openVault(); } : null, reconnect: () => reconnect(), fullscreen, end: () => end(), settings: { rows: () => settingRows() } };
  const toConnections = () => { if (host) host.start(); else location.href = '/connections'; };
  /* the performance line (statusbar.js: fps, response, rate, size, encoder, quality): on or off, kept on this device */
  const perfStore = 'rs.perfline';
  let perfOn = (() => { try { return localStorage.getItem(perfStore) === '1'; } catch { return false; } })();
  const statusbar = new StatusBar(frame.perf); statusbar.show(perfOn);
  const setPerfLine = (on) => { perfOn = !!on; try { localStorage.setItem(perfStore, perfOn ? '1' : '0'); } catch { /* this page only */ } statusbar.show(perfOn); frame.syncBand(); if (ui.paintInfo) ui.paintInfo(); };

  /* the keys of a phone: the bottom row and the grid (key-rows.js). A computer has its keys panel in the top row; the rows still hold the hold keys' state. */
  const rows = new KeyRows({
    kind: 'desktop', connId: spec.id, say: (text) => note(text),
    down: (sym) => { if (client) client.sendKeyEvent(true, sym); }, up: (sym) => { if (client) client.sendKeyEvent(false, sym); },
    actions: {
      keyboard: () => toggleKeyboard(),
      // the one paste: the device's clipboard, else the newest of the history; never both
      pastetext: () => clipboard.wire.paste({
        read: () => readDeviceText({ onHint: (h) => note(t(h)) }), send: (text) => pasteHere(textSig(text), () => pasteText(text), () => pasteWhenTaken()), problem: (key) => { if (key) note(t(key), 4000); },
        refused: (key) => { panel.open('clip'); if (key) note(t(key), 6500); },
      }),
      clip: () => panel.toggle('clip'),
      menu: () => ui.toggleMenu(),
      rows: () => rows.setExpanded(!rows.expanded),
      zoomin: () => zoom.step('in'), zoomout: () => zoom.step('out'),
      sendfile: () => sender.pickFiles(), sendfolder: () => sender.pickFolder(), photo: () => sender.pickPhoto(), pasteimg: () => pasteImageKey(), fullscreen,
      touchmode: () => { const next = touch.config().mode === 'pad' ? 'direct' : 'pad'; touch.setConfig({ mode: next }); note(t(next === 'pad' ? 'rs.js.ph.mode_pad' : 'rs.js.ph.mode_direct'), 1500); rows.paint(); },
    },
  });

  syncKeys(rows);
  // the keys that fit the program in front, where the agent of the machine tells which that is (key-sets.js); without one nothing changes
  const fitRows = (st) => rows.setFit(st.available ? fitFor(st.windows, st.apps, getLang()) : null, loadFitOn(localStorage));
  const fitKeys = { on: () => loadFitOn(localStorage), toggle: () => { saveFitOn(localStorage, !loadFitOn(localStorage)); rows.setFit(rows.fit, loadFitOn(localStorage)); } };

  /* the side panel: the clipboard, the files and the vault (side-panel.js) */
  const panel = createSidePanel({ root: rootEl, frame, phone: () => phone, onLeave: () => frame.stage.focus() });
  const clipPane = panel.add('clip', { title: t('rs.js.clipboard') }), filesPane = panel.add('files', { title: t('rs.js.files') });
  const vaultPane = hasVault ? panel.add('vault', { title: t('rs.js.vault') }) : null;
  const quick = { paste: () => rows.o.actions.pastetext(), keyboard: () => rows.o.actions.keyboard() };

  /* the windows and the load of the machine (agent-bar.js: the same for a terminal) */
  const agentBar = createAgentBar({ spec, phone: () => phone, info, connected: () => !!client && client.connected, ui: () => ui, onState: (st) => { syncPanelCut(st); desk.windows(st); fitRows(st); } });
  const taskbar = agentBar.taskbar;
  /* the open sessions of this browser for the session pill */
  const inDesk = inDeskWindow(readDeskPage());
  const sessions = sessionList({ name: spec.name, inDesk });
  sessions.onPut((m) => { if (m.person === rootEl.dataset.person && toMachine(m.text) === 'sent') note(t('rs.js.tm.received'), 3000); });          // a text given from another open session (the menu "Clipboard")
  /** Builds the two bands for the layout now (a phone's or a computer's) and returns what they offer to the page. */
  const buildBands = () => (phone
    ? buildPhoneBars(frame, { ...common, panel, name: spec.name, back: toConnections, sessions, rows, fitKeys, taskbar, ph: phoneThings() })
    : buildComputerBars(frame, { toDesk: () => desk?.refresh(),
      ...common, panel, name: spec.name, id: spec.id, colour: rootEl.dataset.colour, label: rootEl.dataset.label, inDesk, rows, taskbar, leave, back: toConnections,
      go: (m) => { location.href = '/session/' + m.id; }, focus: () => frame.stage.focus(),
      editConnection: rootEl.dataset.quick === '1' ? null : () => { location.href = '/connections/' + spec.id; },
      keysTaken: () => grabbed,
      windows: { state: () => agentBar.wb.state, refresh: () => agentBar.wb.poll(), setMode: taskbar.setMode, loadApps: taskbar.loadApps, launch: taskbar.launch, activate: taskbar.activate },
      picture: {
        zoom: { percent: () => zoomPercent(k), fixed: ownSize, step: (dir) => setK(stepK(k, dir)), set: (p) => setK(kForPercent(p)) },
        resolution: () => stored.resolution, setResolution: (v) => setResolution(v),
        performance: settingsOf(spec.kind).performance ? () => !!stored.performance : null, setPerformance: (v) => keepSetting('performance', v),
        redraw: () => { if (client && client.connected) client.requestPicture(); fit(); }, quality: () => quality, setQuality, perf: { on: () => perfOn, toggle: () => setPerfLine(!perfOn) }, popOut, pinBack: common.pinBack,
      },
      sound: settingsOf(spec.kind).sound ? {
        on: soundOn, toggle: () => toggleSound(), volume: () => loadVolume(localStorage), setVolume,
        micCan: () => !!client?.audio?.micSupported, micOn: () => !!client?.audio?.micOn, toggleMic: () => toggleMic(), micLevel: () => client?.audio?.micLevel || 0,
      } : {},
      send: { files: () => sender.pickFiles(), folder: () => sender.pickFolder() }, transfer: () => (transfer ? [transfer] : []),
    }));
  let ui = buildBands();
  if (phone) pictureMap = createPictureMap({ stage: frame.stage, display: () => display, zoom: () => touch.zoom(), width: () => (rootEl.classList.contains('ph-land') ? 96 : 62) });
  /* the JulOS desk (desk-link.js, DECISIONS 32): the machine's programs go to the desk's taskbar, the bar into the title bar, and the desk's asks come back bound to this session and its windows */
  const still = createStill({ connId: spec.id, frame: () => (client && client.connected && display && !document.hidden && display.drawnOnce ? display.flatten() : null) });
  const desk = createDeskLink({
    conn: spec.id, name: spec.name, t, kind: spec.kind, vault: hasVault, ui: () => ui, path: location.pathname, colour: spec.colour, label: spec.label, pins: taskbar.pinned,
    sizing: (on) => holdSize(on),
    act: (action, what) => { if (action === 'end') end(); else if (action === 'again') common.extra(); else if (action === 'cad') chord('ctrl+alt+delete'); else taskbar.fromDesk(action, what); },
  });
  /**
   * The phone test changed (the window made wider or narrower, the device turned): the bands are built again for the other layout on the same stage, so the picture and the
   * connection stay. Open sheets and menus close, the side panel stays; the taskbar or the chips are drawn from what the window bar knows.
   */
  function relayout(next) {
    phone = next;
    if (ui.pop) ui.pop.close();
    rootEl.classList.toggle('rs-phone', phone); rootEl.classList.toggle('rs-pc', !phone);
    info.setPhone(phone);
    frame.reset(phone);
    ui = buildBands();
    pictureMap?.remove(); pictureMap = phone ? createPictureMap({ stage: frame.stage, display: () => display, zoom: () => touch.zoom(), width: () => (rootEl.classList.contains('ph-land') ? 96 : 62) }) : null;
    panel.layout();
    if (!phone) { panOff = 0; frame.view.style.translate = ''; }
    if (ui.setMicLive) ui.setMicLive(micShown);
        desk.relayout(); agentBar.redraw(); syncPanelCut(agentBar.wb.state); updateInfo(); frame.syncBand(); fit(); scheduleSize();
  }
  followLayout(layoutQuery, relayout);
  /** The machine's own panel is replaced by the taskbar (a computer): cut it out of the picture by the work area the agent reports. The panel of a phone's machine stays. */
  function syncPanelCut(st) {
    const next = !phone && st.available ? normalizeTb(panelFromWorkarea(st.workarea)) : null;
    if (next && cutTb && next.side === cutTb.side && Math.abs(next.p - cutTb.p) <= 1) return;       // a pixel of rounding is no new cut
    if (!next && !cutTb) return;
    cutTb = next; fit(); scheduleSize(); shown.schedule();
  }
  const stopWindowBar = () => { agentBar.stop(); desk.lost(); rows.setFit(null); };

  /* the clipboard (clip-page.js): the history of all servers, the pins and the panel; lives longer than one connection */
  /* which way the clipboard goes (the menu "Clipboard"), kept per connection on this device: 'both', 'to' the machine, 'from' it */
  const dirKey = 'rs.clipdir.' + spec.id;
  let clipDir = (() => { try { const v = localStorage.getItem(dirKey); return v === 'to' || v === 'from' ? v : 'both'; } catch { return 'both'; } })();
  const clipboard = createClipboard({
    phone: () => phone, others: () => otherSessions(sessions),
    root: rootEl, spec, panel, pane: clipPane, say: (text, ms) => note(text, ms),
    actions: {
      target: () => (client && client.connected ? { kind: 'picture', conn: spec.id } : null),
      clipboard: (text) => toMachine(text),
      pasteKey: () => pasteWhenTaken(),
      image: (blob, name) => sender.send([{ path: name, file: new File([blob], name, { type: blob.type }) }], { quiet: true }),
      offered: (ref) => !!incoming.files && String(incoming.files.batch) === ref,
      fetchFiles: (entry) => pullFiles(entry),
    },
    files: { rows: (ref) => (incoming.files && String(incoming.files.batch) === ref ? topLevel(incoming.files.list) : null), download: (path, label, name) => incoming.download(path, label, name), busy: () => incoming.running },
    tools: {
      sendText: (text) => { const r = toMachine(text); if (r === 'sent') clipboard.wire.deviceText(text); return r; },
      typeText: async (text) => !!client && client.connected && (await client.typeText(text)),
      pickPhoto: () => sender.pickPhoto(), pickFiles: () => sender.pickFiles(), pickFolder: () => sender.pickFolder(), pasteImage: () => pasteImageKey(), sendFiles: (files) => sender.sendFiles(files), autoPaste: { on: () => autoPaste, set: (on) => { autoPaste = !!on; saveAutoPaste(autoPaste); note(t(autoPaste ? 'rs.js.photo_autopaste_on' : 'rs.js.photo_autopaste_off'), 2200); } },
      direction: { get: () => clipDir, set: (v) => { clipDir = v; try { if (v === 'both') localStorage.removeItem(dirKey); else localStorage.setItem(dirKey, v); } catch { /* this page only */ } } },
    },
  });
  /* the files: this device beside the computer, whose list comes over an SSH connection to the same machine when there is one (files-panel.js, docs/DECISIONS.md 50); else what is sent goes into its clipboard */
  filesPanel = createFilesPanel({
    sheet: filesPane, connId: spec.id, desktop: true, admin: spec.settings, name: spec.name, phone: () => phone, setWide: (on) => panel.setWide(on), say: note, photo: () => sender.pickPhoto(),
    clip: async (items) => { if (await sender.send(items)) filesPanel.arrived(items.length === 1 ? items[0].path : t('rs.js.f.n_items', { n: items.length }), spec.name, items.reduce((n, i) => n + (i.file ? i.file.size : 0), 0)); },
  });
  filesPane.hooks({ onOpen: () => filesPanel.show(), onClose: () => filesPanel.hidden() });
  /** The key "paste image": the picture of the device's clipboard goes to the machine; where the page may not read it, the sheet opens with its field, and a picture pasted there goes. */
  async function pasteImageKey() {
    if ((await sender.pasteImage()) !== 'fallback') return;
    panel.open('clip');
    setTimeout(() => { const f = clipboard.sheet.field(); if (f) f.focus(); }, 60);
  }

  /* the vault (Vaultwarden): it shows in the side panel, typing a password into this session without dead keys */
  async function mountTheVault() {
    const d = rootEl.dataset;
    const { mountVault } = await import('./vault-ui.js');
    return mountVault({
      root: rootEl, host: vaultPane, stage: frame.stage,
      config: { origin: d.vault, host: d.host || '', port: Number(d.port) || 0, kind: spec.kind, user: spec.user, itemId: d.vaultItem || '', name: spec.name },
      target: { connected: () => !!client && client.connected, type: async (text) => !!client && client.connected && (await client.typeText(text)), focus: () => frame.stage.focus() },
      remember: async (id) => (await door('POST', '/api/remote/vault-item', { connection: spec.id, item: id || '' })).ok,
      onSecret: (text) => clipboard.history.skip(text),
    });
  }
  if (hasVault) { openVault = () => panel.open('vault'); mountTheVault(); }
  if (phone) panel.restore();

  /* the info: the dot and the connection text every second (the machine's load comes from the sysinfo poll) */
  function updateInfo() {
    const now = Date.now(), c = client;
    const sample = c && c.perf ? c.perf.sample(performance.now()) : { fps: 0, kbps: 0, reaction: null };
    const level = connLevel({ connected: !!c && c.connected, reconnecting, ms: sample.reaction, reconnectedAt, now });
    sample.reaction = sample.reaction ?? (c && c.connected ? c.rtt : null);          // what a key or a click took, else the way there and back
    last = { ms: sample.reaction, fps: sample.fps, kbps: sample.kbps, level };
    info.setConn(level, connText({ fps: sample.fps, ms: sample.reaction, kbps: sample.kbps }, (n) => fmtNumber(n, 1), { phone: phone }), { ms: sample.reaction, fps: sample.fps, kbps: sample.kbps });
  }
  setInterval(() => { grab.refresh(); if (host) host.line(window, !everConnected || !reconnecting && !lostForGood); if (!unseen()) updateInfo(); }, 1000); updateInfo();

  /* ---------- keys, clipboard, resolution, sound ---------- */
  function chord(text) {
    if (!client || !client.connected) return;
    const syms = parseChord(text);
    syms.forEach((s) => client.sendKeyEvent(true, s));
    [...syms].reverse().forEach((s) => client.sendKeyEvent(false, s));
  }
  /** Text into the machine's clipboard: from now on that is what it holds. Says so only when it did not go. */
  function toMachine(text) {
    const r = client ? client.sendClipboardText(text) : 'offline';
    clipDiag.sentText(text.length, r);
    if (r === 'sent') order.sent(textSig(text)); else note(t('rs.js.clip_' + r));
    return r;
  }
  /** The paste key, once the machine has taken the new list (else it pastes what it had before). byKey: the person holds the keys (pc-keys.js), else a whole Ctrl+V. */
  async function pasteWhenTaken(byKey = false, since = 0) {
    if ((await pasteGate.wait(since)) === 'refused') return note(t('rs.js.clip_refused'), 4000);
    if (byKey) keys.pressPaste(); else chord('ctrl+v');
  }
  /** This device's clipboard is pasted into the machine: it goes there first when it is the newest of both, else only the key is pressed. */
  function pasteOwn(sig, send, press = () => pasteWhenTaken()) { if (order.paste(sig) === 'send') send(); else press(); }
  /** A line with one button for a while: what it offers is done with one press. */
  let offerTimer = 0;
  function offerLine(text, act, ms = 9000) {
    const off = () => { clearTimeout(offerTimer); frame.msg.release('offer'); };
    off(); frame.msg.hold('offer', text, { label: act.label, run: () => { off(); act.run(); } });
    offerTimer = setTimeout(off, ms);
  }
  /** Files copied on another computer: they come through the page that holds its session and are pasted here (clip-files.js). */
  let pulling = null, pulled = null;
  const filePeer = createFilePeer({
    person: rootEl.dataset.person || '', ticket: (path) => incoming.ticketFor(path),
    held: (id) => { const e = clipboard.history.list().find((x) => x.id === id); return e && e.here && e.kind === 'files' && incoming.files && String(incoming.files.batch) === e.ref ? incoming.files.list : null; },
  });
  async function pullFiles(entry) {
    if (pulled && pulled.id === entry.id && sameClip(pulled.sig, order.machine)) { keys.pressPaste(); return; }          // they lie there already
    if (pulling) { note(t('rs.js.send.busy')); return; }
    const stop = pulling = new AbortController(), name = entry.name, from = entry.from.name;
    try {
      const list = await filePeer.list(entry.id);
      if (!list) { note(t('rs.js.clip_pull_gone', { from }), 5000); return; }
      const files = list.filter((f) => !f.dir), plan = planSend(files.map((f) => ({ path: f.name, file: { size: Math.max(f.size, 0) } })), (client && client.limits) || undefined);
      if (files.length && !plan.ok) { note(plan.error, 5000); return; }
      const items = await filePeer.fetch(entry.id, list, { signal: stop.signal, step: (f, i) => frame.msg.hold('pull', t('rs.js.clip_pulling', { name: files.length > 1 ? `${i + 1}/${files.length}` : name, from }), { label: t('rs.js.send.cancel'), run: () => stop.abort() }) });
      frame.msg.release('pull');
      if (await sender.send(items, { pasteAfter: true })) pulled = { id: entry.id, sig: itemSig(items) };
    } catch { if (!stop.signal.aborted) note(t('rs.js.clip_pull_failed', { from }), 5000); }
    finally { pulling = null; frame.msg.release('pull'); }
  }
  /** Pastes what this device holds, unless files of another computer are newer. When that is not certain this device wins, and the files are one press away. */
  function pasteHere(sig, send, press) {
    if (clipDir === 'from') { press(); return; }          // nothing of this device goes there: the key pastes what the machine holds
    const e = newerElsewhere({ list: clipboard.history.list(), conn: spec.id, sig, known: { sig: order.device, at: order.seenAt }, at: filePeer.deviceAt, same: sameClip, textSig });
    if (e.entry && e.sure) { order.look(sig); pullFiles(e.entry); return; }
    pasteOwn(sig, send, press);
    if (e.entry) offerLine(t('rs.js.clip_pull_offer', { name: e.entry.name, from: e.entry.from.name }), { label: t('rs.js.paste'), run: () => pullFiles(e.entry) });
  }
  function pasteText(text, byKey) { if (toMachine(text) === 'sent') pasteWhenTaken(byKey); }
  /** The volume of the sound output (percent of the list, kept on this device): the gain of the audio output. */
  function setVolume(pct) {
    saveVolume(localStorage, pct);
    if (client) client.audio.setVolume(volumeToGain(pct));
    note(t('rs.js.volume_pct', { n: pct }), 1500);
  }
  async function toggleMic() {
    if (!client || !client.audio) return;
    const a = client.audio;
    micKeeper.forget();
    try { if (a.micOn) a.stopMic(); else await a.startMic(); } catch (e) {
      note(e && e.message ? e.message : t('rs.js.set_failed'), 6000);
      if (phone) diagAudio.open();          // the message line of a phone cuts the sentence: the check says it whole, with the way to allow it
    }
  }
  /** The microphone (mic-keeper.js): off until the person switches it on, off again when nobody has seen the page for long, on again by itself after a line that broke for a moment. */
  const micKeeper = new MicKeeper({ off: () => { if (client && client.audio.micOn) { client.audio.stopMic(); note(t('rs.js.mic_hidden'), 8000); } } });
  function micBack(c, what) {
    if (what === 'on') c.audio.startMic().catch(() => note(t('rs.js.mic_gone'), 6000)); else if (what === 'off') note(t('rs.js.mic_gone'), 6000);
  }
  let micShown = false;
  function micChanged(c) {
    if (client !== c || micShown === c.audio.micOn) return;
    micShown = c.audio.micOn;
    if (ui.setMicLive) ui.setMicLive(micShown);
  }
  /** Sound as the person left it: on, unless switched off (a browser that wants a gesture first plays from the next tap or key on, stream-audio.js). A new connection starts with nothing, so each one is told. */
  function startSound(c) {
    if (!settingsOf(spec.kind).sound || !c.audio || !c.audio.supported) return;
    c.audio.setVolume(volumeToGain(loadVolume(localStorage)));
    if (wantSound) c.audio.enable().then(() => c.audio.connected(), (e) => note(e && e.message ? e.message : t('rs.js.set_failed'), 3600));
  }
  async function toggleSound() {
    if (!client) return;
    const a = client.audio;
    if (!a.supported) return note(t('rs.js.no_audio'));
    wantSound = !a.wanted;
    if (a.wanted) { a.disable(); } else { await a.enable(); }
    keepSetting('sound', !!a.wanted);
  }

  /* ---------- what the menu sets (session-settings.js): sound, speed and resolution are kept in the connection, the frame rate and the zoom on this device ---------- */
  const stored = { sound: spec.sound, performance: spec.performance, resolution: spec.resolution };      // what the connection holds now
  let connectedWith = { sound: spec.sound, performance: spec.performance }, reconnectPending = false;      // what the running connection was opened with
  /** Keeps one setting in the connection; says so (or that it did not work). A setting that needs a reconnect says that, and the menu then offers "Reconnect now". */
  async function keepSetting(key, value) {
    const body = patchOf(spec.kind, spec.id, key, value);
    if (!body) return false;
    const r = await door('POST', '/api/remote/session-settings', body);
    if (!r.ok) { note(t('rs.js.set_failed')); return false; }
    stored[key] = value;
    if (needsReconnect(key, value, connectedWith)) { reconnectPending = true; note(t('rs.js.set_reconnect')); }
    else { if (key === 'performance') reconnectPending = false; note(t('rs.js.set_saved'), 1800); }
    return true;
  }
  async function setResolution(value) {
    if (!(await keepSetting('resolution', value))) return;
    spec.resolution = value; fixedAsked = false; fit();
    if (client && client.connected) pushSize(true);
  }
  function setKbMode(m) {
    kbMode = normalizeKbMode(m); try { localStorage.setItem('rs.kbmode', kbMode); } catch { /* this page only */ }
    note(kbMode === 'pan' ? t('rs.js.kb_pan_note') : t('rs.js.kb_follow_note'), 2200); kbChanged();
  }
  function setQuality(id) {
    quality = normalizeQuality(id); saveQuality(localStorage, spec.id, quality); statusbar.setQuality(quality);
    if (client) client.setQuality(quality);
    note(t('rs.js.set_saved'), 1200);
  }
  /**
   * The rows of the menu that are settings (at most four, no labels between): { kind: 'switch', label, on, toggle } or { kind: 'choice', label, value, items: [{ label, checked, run }] }.
   * Sound and speed are switches; resolution and frame rate show their value and open a small list of their choices.
   */
  function settingRows() {
    const has = settingsOf(spec.kind), rows = [];
    const onOff = (v) => t(v ? 'rs.js.set_on' : 'rs.js.set_off');
    if (has.sound) rows.push({ id: 'sound', kind: 'switch', label: t('rs.js.sound'), on: () => soundOn(), toggle: () => toggleSound() });
    if (has.sound) { const v = loadVolume(localStorage); rows.push({ id: 'volume', kind: 'choice', label: t('rs.js.volume'), value: t('rs.js.volume_pct', { n: v }), items: VOLUMES.map((p) => ({ label: t('rs.js.volume_pct', { n: p }), checked: p === v, run: () => setVolume(p) })) }); }
    // the microphone: the engine sends it (stream-audio.js startMic), so the Sound menu offers it where the browser can record
    if (has.sound && client && client.audio && client.audio.micSupported) rows.push({ id: 'mic', kind: 'switch', label: t('rs.js.mic'), on: () => !!(client && client.audio.micOn), toggle: () => toggleMic() });
    if (has.performance) rows.push({ id: 'performance', kind: 'switch', label: t('rs.js.set_perf'), on: () => !!stored.performance, toggle: () => keepSetting('performance', !stored.performance) });
    const resName = (v) => (v ? v.replace('x', ' \u00d7 ') : t('rs.js.res_window'));
    if (has.resolution) rows.push({ id: 'resolution', kind: 'choice', label: t('rs.js.set_res'), value: resName(stored.resolution), items: resolutionEntries(stored.resolution, resName).map((e) => ({ label: e.label, checked: e.checked, run: () => setResolution(e.value) })) });
    if (has.frameRate) rows.push({ id: 'frameRate', kind: 'choice', label: t('rs.js.set_quality'), value: QUALITIES.find((q) => q.id === quality)?.label || '', items: QUALITIES.map((q) => ({ label: q.label, checked: q.id === quality, run: () => setQuality(q.id) })) });
    return rows;
  }
  /** What the phone view asks of this page (phone-bars.js). */
  function phoneThings() {
    const has = settingsOf(spec.kind);
    return {
      mark: { key: spec.id, sign: rootEl.dataset.sign, colour: rootEl.dataset.colour, label: rootEl.dataset.label },
      editHref: rootEl.dataset.quick === '1' ? null : `/connections/${spec.id}`,
      numbers: () => [last?.ms ?? null, last?.fps ?? 0, last?.kbps ?? 0, last?.level ?? 'bad'],
      line: (ms, fps, kbps) => linkNumbers({ ms, fps, kbps }, { t, num: (n, d) => fmtNumber(n, d) }),
      used: () => {},
      keyboard: { toggle: () => toggleKeyboard() },
      touch: {
        mode: () => touch.config().mode, setMode: (m) => { touch.setConfig({ mode: m }); rows.paint(); },
        speed: () => (touch.config().mode === 'pad' ? touch.config().padSpeed : undefined), setSpeed: (v) => touch.setConfig({ padSpeed: v }), settings: () => touch.openSettings(),
      },
      zoom: { percent: () => zoomPercent(k), fixed: () => ownSize(), step: (d) => setK(stepK(k, d > 0 ? 'in' : 'out')), set: (p) => setK(kForPercent(p)) },
      res: has.resolution ? { value: () => stored.resolution || '', set: (v) => setResolution(v), list: () => RESOLUTIONS.slice(1) } : null,
      picture: has.performance ? { value: () => !!stored.performance, set: (v) => keepSetting('performance', v) } : null,
      fps: has.frameRate ? { value: () => quality, set: (v) => setQuality(v), list: () => rates(quality).map((q) => [q.id, t('rs.js.ph.fps_' + q.id)]) } : null,
      show: spec.machine ? { state: () => agentBar.wb.state, set: (m) => taskbar.setMode(m) } : null,
      kbMove: { value: () => kbMode, set: (v) => setKbMode(v) }, kbKind: { value: () => inputMode, set: (v) => setInputMode(v) }, autoKb: { on: () => autoKb, set: (v) => setAutoKb(v) },
      perfLine: { on: () => perfOn, toggle: () => setPerfLine(!perfOn) },
      sound: has.sound ? {
        on: () => soundOn(), toggle: () => toggleSound(), volume: () => loadVolume(localStorage), setVolume,
        mic: { can: () => !!(client && client.audio && client.audio.micSupported), on: () => !!(client && client.audio && client.audio.micOn), toggle: () => toggleMic() },
      } : null,
      files: true, leave: () => leave(),
      redraw: () => { if (client && client.connected) client.requestPicture(); fit(); },
      rotate: async () => { try { if (!document.fullscreenElement) await rootEl.requestFullscreen(); await screen.orientation.lock(screen.orientation.type.startsWith('portrait') ? 'landscape' : 'portrait'); } catch { note(t('rs.js.sm.rotate_no'), 4000); } },
      sender: { files: () => sender.pickFiles(), folder: () => sender.pickFolder(), photo: () => sender.pickPhoto(), autoPaste: { on: () => autoPaste, set: (on) => { autoPaste = !!on; saveAutoPaste(autoPaste); note(t(autoPaste ? 'rs.js.photo_autopaste_on' : 'rs.js.photo_autopaste_off'), 2200); } } },
      fullscreen: () => fullscreen(),
    };
  }
  /** A short note goes to the message line of the top band (nothing lies over the picture). */
  function note(text, ms) { frame.msg.say(text, ms); }

  /* ---------- the keyboard of a phone: a field that holds no text, so the keys of the device reach the remote machine ---------- */
  /* one field at a time, by the mode (kb-mode.js): of several lines, so that Enter is Enter and pasted lines stay lines; a password field = no suggestions; one that takes images from the keyboard */
  const kbPlain = el('textarea', 'rs-kbin'), kbSecret = el('input', 'rs-kbin'); kbSecret.type = 'password';
  for (const n of [kbPlain, kbSecret]) { n.autocomplete = 'off'; n.spellcheck = false; n.dataset.lpignore = 'true'; n.dataset.formType = 'other'; }
  const kbRich = el('div', 'rs-kbin'); kbRich.contentEditable = 'true'; kbRich.setAttribute('role', 'textbox'); kbRich.spellcheck = false;
  // the key is Enter: without the hint Android makes it "next", which leaves the field for the one after it instead of pressing anything
  const kbFields = { lines: kbPlain, secret: kbSecret, rich: kbRich };
  for (const n of Object.values(kbFields)) { n.setAttribute('aria-label', t('rs.js.device_keyboard')); n.setAttribute('enterkeyhint', 'enter'); n.setAttribute('autocapitalize', 'none'); n.setAttribute('autocorrect', 'off'); }
  let inputMode = loadInputMode(localStorage), autoKb = loadAutoKb(localStorage), kbInput = kbPlain;
  function applyInputMode() {
    if (document.activeElement === kbInput) kbInput.blur();
    kbInput = kbFields[fieldOf(inputMode)];
    for (const n of Object.values(kbFields)) if (n !== kbInput) n.remove();
    rootEl.append(kbInput);          // only the one in use is on the page: nothing can jump into another
    setKbValue(kbInput, ''); kbSync.clear();
  }
  applyInputMode();
  function onKbInput(e) {
    if (e.currentTarget !== kbInput) return;
    const r = kbSync.feed(kbValue(kbInput), { composing: e.isComposing });
    if (!client) return;
    for (let i = 0; i < r.back; i++) tap(KS.backspace);
    for (const ch of r.add) tap(charKeysym(ch));
    if (r.reset) { setKbValue(kbInput, ''); kbSync.clear(); }
  }
  function kbEnter() { setKbValue(kbInput, ''); kbSync.clear(); tap(KS.enter); }
  /** Pictures from the keyboard (stickers, GIFs) go to the machine as files, as in JulOS 0.37. */
  const kbFiles = (e, data) => { const files = data && data.files; if (!files || !files.length || !client) return false; e.preventDefault(); sender.sendFiles([...files]); return true; };
  for (const n of Object.values(kbFields)) {
    // a keyboard that names no key (229) says Enter only as a line break of the field
    n.addEventListener('beforeinput', (e) => { if (kbFiles(e, e.dataTransfer)) return; if (!e.isComposing && (e.inputType === 'insertLineBreak' || e.inputType === 'insertParagraph')) { e.preventDefault(); kbEnter(); } });
    n.addEventListener('input', onKbInput); n.addEventListener('focus', kbChanged); n.addEventListener('blur', () => { setKbValue(n, ''); kbSync.clear(); kbChanged(); });          // what was typed before belongs to the place before: a correction must not take it back somewhere else
    n.addEventListener('keydown', (e) => { if (e.key in NAMED && !e.isComposing) { if (e.key === 'Backspace' && kbValue(kbInput) && !rows.sticky.any()) return;          /* the field shows what is taken back: its input event tells how much (a correction of the keyboard counts on that text) */ e.preventDefault(); if (e.key === 'Enter') kbEnter(); else tap(NAMED[e.key]); } });
  }
  // pasted out of the menu of the keyboard: a picture goes as a file, text is typed as it is, with its lines
  for (const n of Object.values(kbFields)) n.addEventListener('paste', (e) => { if (kbFiles(e, e.clipboardData)) return; const text = e.clipboardData && e.clipboardData.getData('text/plain'); if (text && client) { e.preventDefault(); client.typeText(text); } });
  function setInputMode(m) { inputMode = normalizeInputMode(m); saveInputMode(localStorage, inputMode); applyInputMode(); note(t(INPUT_MODE_TEXT[inputMode]), 2000); }
  function setAutoKb(on) { autoKb = !!on; saveAutoKb(localStorage, autoKb); note(t(autoKb ? 'rs.js.autokb_on' : 'rs.js.autokb_off'), 2200); }
  /** A tap on a phone: when the pointer of the machine is the text pointer (now, or within 1.6 s) the keyboard of the device opens, as in JulOS 0.37. */
  function textFieldTapped() {
    if (!phone || !autoKb) return;
    if (stopWatch) stopWatch();
    if (kbShown()) return;
    if (cursor.ibeam) { openKeyboard(); return; }
    stopWatch = watchForTextField({ isIbeam: () => cursor.ibeam, active: () => !!client && client.connected && !kbShown(), open: openKeyboard });
  }
  function tap(sym) { if (client) { client.sendKeyEvent(true, sym); client.sendKeyEvent(false, sym); rows.used(); } }
  /* the keyboard of the device: Android closes it with the back gesture and leaves the focus in the field, so a focus alone would not open it again */
  const kbShown = () => document.activeElement === kbInput && (!area || !area.seen || area.open());
  function openKeyboard() { kbInput.blur(); kbInput.focus(); }
  function toggleKeyboard() { if (kbShown()) kbInput.blur(); else openKeyboard(); }
  if (phone) {
    area = followVisibleArea({ root: rootEl, onKeyboard: (open) => { if (open && area) area.seen = true; rootEl.classList.toggle('kb-open', open); if (!open && document.activeElement === kbInput) kbInput.blur(); kbChanged(); } });
  }

  rows.onToggle = () => frame.syncBand();

  /* ---------- the keyboard of a computer (pc-keys.js): a hidden field in the stage has the focus, so dead keys, AltGr and input methods work ---------- */
  const pcField = el('textarea', 'rs-kbin'); pcField.setAttribute('aria-label', t('rs.js.device_keyboard')); pcField.setAttribute('autocomplete', 'off'); pcField.setAttribute('autocapitalize', 'off'); pcField.setAttribute('autocorrect', 'off');
  pcField.spellcheck = false; pcField.tabIndex = -1; pcField.inputMode = 'none';
  frame.stage.append(pcField);
  const focusStage = frame.stage.focus.bind(frame.stage);
  frame.stage.focus = () => { if (phone) focusStage(); else if (!grab.away) pcField.focus({ preventScroll: true }); };          // whoever gives the picture the keys gives them to the field; after a way out only the person does
  frame.stage.addEventListener('focus', () => { if ((!phone || hasKeys()) && !grab.away) pcField.focus({ preventScroll: true }); });
  const takeTyped = () => { const text = pcField.value; pcField.value = ''; if (text && client && client.connected) keys.typed(text); };
  pcField.addEventListener('input', (e) => { if (!e.isComposing) takeTyped(); });
  pcField.addEventListener('compositionend', takeTyped);
  const inPicture = (e) => e.target === pcField || e.target === frame.stage;
  const grab = createKeyGrab({
    win: window, picture: frame.stage, overlay: frame.overlay, storage: localStorage, tab: inTab, computer: () => (!phone || hasKeys()) && !inPhoneShell(),
    mine: (target) => inPicture({ target }), live: () => !!client && client.connected && !inBack,
    closes: () => !!(ui.pop && ui.pop.isOpen()) || !!panel.current() || (frame.sheetList || []).some((s) => s.isOpen()),
    first: (e) => tabKey(e, host), sync: (e) => keys.sync(e),
    down: (e) => { if (keys.down(e) === 'stop' || browserKey(e)) e.preventDefault(); }, up: (e) => { if (keys.up(e)) e.preventDefault(); },
    focus: () => frame.stage.focus(), blur: () => { if (frame.stage.contains(document.activeElement)) document.activeElement.blur(); },
    release: () => { if (client) client.releaseAll(); keys.clear(); },
    changed: (on) => { grabbed = on; lock.want(on); ui.refresh?.(); }, say: note, texts: { first: t('rs.js.keys_first'), left: t('rs.js.keys_left'), edge: t('rs.js.keys_edge'), back: t('rs.js.keys_back') },
  });
  /* a copy of the machine that this device refused (no focus, no gesture) waits and is offered again at the next gesture of the person; copying elsewhere or leaving drops it (clip-incoming.js, as 0.37) */
  const gesture = (e) => { if (e && e.type !== 'focus') order.hand(); if (e && e.type === 'keydown' && copies(e)) early.begin(); incoming.retry(); };
  /* back from elsewhere: what lies here now came before anything that is copied on the machine from here on (only where the browser lets the page look without asking) */
  addEventListener('focus', () => { deviceNow(textSig).then((d) => { if (d && document.hasFocus()) order.look(d.sig); }); });
  addEventListener('focus', gesture); frame.stage.addEventListener('pointerdown', gesture); frame.stage.addEventListener('keydown', gesture); for (const n of Object.values(kbFields)) n.addEventListener('keydown', gesture);
  addEventListener('blur', () => { incoming.away(); early.left(); }); document.addEventListener('visibilitychange', () => { if (document.hidden) { incoming.away(); early.left(); } });
  for (const ev of ['copy', 'cut']) document.addEventListener(ev, () => { incoming.copied(); order.copiedHere(); }, true);
  frame.stage.addEventListener('paste', async (e) => {
    if (!inPicture(e) || !client) return;
    e.preventDefault();
    const dt = e.clipboardData, files = dt && dt.files ? [...dt.files] : [], plain = (dt && dt.getData('text/plain')) || '';
    const kind = classifyPaste({ types: dt ? [...dt.types] : [], files, plain }), press = () => keys.pressPaste();
    if (kind === 'files') {
      const { items, skipped } = await filesFromTransfer(dt);          // a folder comes with all that is in it
      if (skipped.length) note(t('rs.js.send.unreadable', { list: skipped.slice(0, 2).join(', ') }));
      const one = items.length === 1 && items[0].file && /^image\//.test(items[0].file.type) ? items[0].file : null;
      if (items.length) pasteHere(one ? await signatureOf(one) : itemSig(items), () => sender.send(items, { pasteAfter: true }), press);
    } else if (kind === 'text') pasteHere(textSig(plain), () => { clipboard.wire.deviceText(plain); pasteText(plain, true); }, press);
    else if (order.machine || newerElsewhere({ list: clipboard.history.list(), conn: spec.id, sig: null, known: { sig: null, at: 0 }, at: () => null, same: sameClip, textSig }).entry) pasteHere(null, press, press);
    else clipboard.wire.paste({ read: async () => ({ text: '' }), send: () => {}, problem: () => note(t('clipdiag.noText'), 2600) });
  });
  frame.stage.addEventListener('focusout', (e) => { if (e.relatedTarget === pcField || e.relatedTarget === frame.stage) return; if (client) client.releaseAll(); keys.clear(); rows.releaseMods(); });
  frame.stage.addEventListener('contextmenu', (e) => e.preventDefault());
  const hasFiles = (e) => e.dataTransfer && [...(e.dataTransfer.types || [])].includes('Files');
  frame.stage.addEventListener('dragover', (e) => { if (hasFiles(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
  frame.stage.addEventListener('drop', async (e) => { if (!hasFiles(e)) return; e.preventDefault(); const { items, skipped } = await filesFromTransfer(e.dataTransfer); if (skipped.length) note(t('rs.js.send.unreadable', { list: skipped.slice(0, 2).join(', ') })); if (items.length) sender.send(items); });
  dropZone(frame.stage, () => ({ kind: 'picture', conn: spec.id, server: spec.name, folder: '', writes: true }));          // only the sign; the drop itself is the line above

  /* ---------- the picture ---------- */
  function fit() {
    if (!display || sizing) return;
    const w = display.getWidth(), h = display.getHeight(); if (!w || !h) return;
    // the layout size, not the box on the screen: a transform reports no size event and the box of a scaled stage would be too small
    // as long as the machine never took a size that was asked for, the whole picture is shown with margins: filling the width would cut off its lower edge (the Dock of a Mac)
    if (tookSize({ w, h }, lastSent)) followed = true;
    const f = fitPicture({ stage: stageDims(), pic: { w, h }, dpr: devicePixelRatio || 1, fixed: ownSize() || (!cutTb && (!followed || !tookSize({ w, h }, stageSize()))), tb: cutTb });          // while the window is pulled: the whole picture, scaled
    scale = f.scale;
    display.scale(scale);
    touch.fitted(f.x, f.y);
    applyPan();
  }
  /** The zoom of the machine's display: another k asks for another resolution (a fixed resolution has none), kept per connection. */
  function setK(v) {
    if (ownSize()) return note(t('rs.js.zoom_fixed'));
    k = clampK(v); saveK(localStorage, spec.id, k);
    note(t('app.displayPct', { p: zoomPercent(k) }), 1500);
    scheduleSize(); shown.schedule();
  }
  // When the size really goes out is decided by the SizeGate (sizegate.js): only a real difference, settled, at most once a second, with a brake, and nothing before the first frame.
  let sizeTimer = 0;
  const pull = new Pull(), sizeWait = new SizeWait((state) => {
    frame.pill(state === 'wait' ? t('rs.js.size_wait') : null);
    if (state === 'failed') frame.msg.hold('size', t('rs.js.size_failed'), { label: t('rs.js.size_again'), run: () => { sizeWait.end(); pushSize(true); } }); else frame.msg.release('size');
  });
  document.addEventListener('pointermove', (e) => { if (!e.buttons && pull.letGo()) scheduleSize(100); }, { capture: true, passive: true });
  /* What the machine's size was asked for: the area in the window, the zoom and the cut. The person moves and pulls the window often (the owner, 23 Dec 2026): as long as it moves only the picture is scaled, a new size is
     asked for when the area has stood still, and an area as before asks for nothing, also on another monitor with another scale factor. */
  let askedArea = null;
  const areaNow = () => { const st = stageDims(); return { w: st.w, h: st.h, k, cut: cutTb ? cutTb.side + cutTb.p : '' }; };
  function scheduleSize(delay = SETTLE_MS) { if (client) gate.observe(Date.now(), stageSize()); clearTimeout(sizeTimer); sizeTimer = setTimeout(() => pushSize(), delay); }
  function pushSize(force = false) {
    if (!client || !client.connected || unseen() || stageArea.gone || sizing) return;
    const now = Date.now();
    if (waitsForFirstFrame(now, connectedAt, frameSeen)) return scheduleSize();
    const want = stageSize(), pinned = fixed || parseSize(spec.resolution);
    // a fixed resolution: a resumed session (or a target that did not take it) may still have the old size; ask once per connection, then never again
    if (pinned && !fixedAsked && display && display.getWidth() && (display.getWidth() !== want.w || display.getHeight() !== want.h)) { fixedAsked = true; gate.sent(now); lastSent = want; client.sendSize(want.w & 0xffff, want.h & 0xffff); return; }
    if (!force && sameArea(areaNow(), askedArea)) return;
    const d = gate.decide(now, want, lastSent, { force });
    if (d.action === 'skip') { askedArea = areaNow(); return; }
    if (d.action === 'wait') return scheduleSize(d.delay);
    gate.sent(now); lastSent = want; askedArea = areaNow(); client.sendSize(want.w & 0xffff, want.h & 0xffff);
    if (display && !tookSize({ w: display.getWidth(), h: display.getHeight() }, want)) sizeWait.asked(followed);
    refitLater();
  }
  /* The desk says when an edge of the window is dragged (base decision 1047): the picture holds still, neither scaled nor asked anew, and is fitted once when the edge is let go. A desk that says nothing: as before. */
  let sizing = false;
  function holdSize(on) {
    if (sizing === !!on) return;
    sizing = !!on;
    if (sizing) { clearTimeout(sizeTimer); return; }
    stageDims(); fit(); shown.schedule(); if (!fixed && !spec.resolution) scheduleSize();
  }
  // a machine that does not take the size tells nothing: when its time is over the picture is fitted again, whole and in the middle
  let keepTimer = 0;
  function refitLater() { clearTimeout(keepTimer); keepTimer = setTimeout(fit, KEEPS_AFTER_MS + 100); }
  if (typeof ResizeObserver === 'function') new ResizeObserver(() => {
    const was = stageArea.gone; stageDims(); pauseIt();
    if (stageArea.gone && !was) fit();              // being minimised the window may have shrunk first: the picture gets back the size it had
    if (stageArea.gone || sizing) return;          // minimised or being pulled: the machine, the picture and its size stay as they are
    fit(); shown.schedule(); if (!fixed && !spec.resolution) scheduleSize(was ? undefined : pull.changed(Date.now()));
  }).observe(frame.stage);
  /** Nobody sees the picture (another tab, a hidden page, a minimised window): the server stops coding it and sends what changed when it is seen again. Sound, microphone and the connection go on. */
  function pauseIt() { if (client) client.setPaused(unseen() || stageArea.gone); }
  if (host) {
    inBack = !host.attach(window, {
      front(on) {
        inBack = !on;
        micKeeper.seen(!unseen()); pauseIt(); if (client) { if (client.audio) client.audio.setActive(on); }
        if (!on) { if (client) client.releaseAll(); keys.clear(); rows.releaseMods(); grab.refresh(); if (document.activeElement) document.activeElement.blur(); return; }
        fit(); scheduleSize(); shown.schedule(); comeBack(0); grab.take(); if (!phone || hasKeys()) frame.stage.focus();
      },
      end: () => end(),
    });
  }
  let hiddenAt = 0;
  document.addEventListener('visibilitychange', () => {
    micKeeper.seen(!unseen());
    pauseIt();
    if (document.hidden) { hiddenAt = Date.now(); rows.releaseMods(); return; }          // a held Ctrl is let go with the page, on the machine and in the row
    scheduleSize(); shown.schedule(); comeBack(hiddenAt ? Date.now() - hiddenAt : 0); hiddenAt = 0;
  });
  addEventListener('online', () => { if (client && !client.connected) comeBack(0); });
  /** The page is visible again (a locked phone, another app, a laptop that slept): is the line still there? A lost one is taken up at once instead of after the next pause (0.37, onPageVisible). */
  function comeBack(away) {
    if (!client || !everConnected || intentional || fatal) return;
    if (client.connected) { if (client.probe(away) !== 'reconnect') return; client.disconnect(true); }
    else if (Date.now() - startedAt < 10000 && !lostForGood) return;          // it is just connecting
    freshTries = 0; start();
  }
  addEventListener('pagehide', () => { rows.releaseMods(); incoming.dispose(); if (client) client.disconnect(true); });

  /* ---------- opening and keeping the session ---------- */
  async function start() {
    const gen = ++generation;
    clearTimeout(retryTimer); startedAt = Date.now(); lostForGood = false;
    fatal = false; intentional = false;
    if (!(await StreamClient.supported())) return frame.message(t('app.errNoDecoder'), [back()]);
    if (!keptAsked && !everConnected && !resume.usable() && !isExtra(location.search)) {      // (a window of a session, or the first page after it was closed, takes the kept one without a question)      // a kept session of this person: take it back or start new (kept-take.js)
      keptAsked = true;
      const r = await offerKept({ door, connId: spec.id, failedText: t('rs.js.kept_failed'), auto: autoTake, reloaded: (() => { try { return sessionStorage.getItem('rs.here.' + spec.id) === '1'; } catch { return false; } })(), sleep, say: (x) => note(x, 4000), open: (ticket) => { if (gen === generation) open('ticket=' + encodeURIComponent(ticket), 'resumed'); },
        ask: (c) => new Promise((res) => frame.message(t(c.watched ? 'rs.js.kept_watched' : 'rs.js.kept_text', { device: c.item.device || '?', n: minutesSince(c.item.since, Date.now()) }), [{ label: t('rs.js.kept_take'), primary: true, run: () => { frame.message(t('app.connecting'), [], true); res('take'); } }, { label: t('rs.js.kept_new'), run: () => res('new') }])) });
      if (gen !== generation || r === 'taken') return;
    }
    if (spec.ask && login.password === undefined && !resume.usable()) return askLogin('');
    frame.message(t('app.connecting'), [], true);
    let ticket = null, query;
    if (resume.usable() && everConnected) query = 'resume=' + encodeURIComponent(resume.token);
    else {
      const size = stageSize(); lastSent = size; askedArea = areaNow();
      connectedWith = { sound: stored.sound, performance: stored.performance }; reconnectPending = false;
      const got = await postTicket(ticketRequest({ connection: spec.id, sid, login, size, acceptCert, forgetCert, quality }));
      acceptCert = forgetCert = null;
      if (gen !== generation) return;
      if (!got.ok) {
        if (got.status === 401) { clipboard.share.signOut(); return frame.message(got.message, [back()]); }
        if (got.code === 'session.password_needed') return askLogin('');
        return frame.message(got.message, [{ label: t('app.reconnect'), run: () => start(), primary: true }, back()]);
      }
      ticket = got.data.ticket; query = 'ticket=' + encodeURIComponent(ticket);
      login = spentLogin.spend(login);      // spent: the ticket holds it on the server now (the next retry asks again, or the connection's own is used); kept for a certificate question
    }
    open(query, ticket ? '' : 'resumed');
  }

  function open(query, how) {
    if (how === 'resumed') askedArea = null;          // the machine may stand at the size of another window or device
    const was = client;
    if (was) { was.onstatechange = was.onerror = null; was.disconnect(true); }
    const c = client = new StreamClient(wsUrl(), spec.layout, { keysyms: spec.kind === 'vnc', us: spec.us, display: display || undefined, resumed: how === 'resumed' });
    c.audio.onchange = () => micChanged(c);
    c.audio.onmicwait = () => { if (client === c) note(t('rs.js.mic_wait'), 6000); };          // nothing on the machine records yet: the person hears of it instead of talking to nobody
    display = c.getDisplay();
    display.showCursor(true);          // the pointer of the remote machine is drawn by the page: the browser's own one is hidden over the picture
    display.oncursor = (canvas, hx, hy) => { cursor = cursorInfo(canvas, hx, hy); };
    display.onfirstframe = () => { if (client === c) { frameSeen = true; scheduleSize(0); } };
    c.quality = quality; statusbar.attach(c); statusbar.setQuality(quality);
    if (display.getElement().parentNode !== frame.view) frame.view.append(display.getElement());
    display.onresize = () => fit(); display.onfresh = (w, h) => { if (client === c && tookSize({ w, h }, lastSent)) sizeWait.end(); };
    if (!mouse) {
      mouse = new MouseInput(frame.stage);
      const send = (s) => {
        if (!client || !client.connected || !display) return;
        const sr = frame.stage.getBoundingClientRect(), p = toRemote(sr.left + s.x, sr.top + s.y, display.getElement().getBoundingClientRect(), { w: display.getWidth(), h: display.getHeight() });
        client.sendMouseState({ ...s, x: p.x, y: p.y });
      };
      mouse.onmousedown = (s) => { frame.stage.focus(); send(s); }; mouse.onmouseup = send; mouse.onmousemove = send;
    }
    c.onsession = (o) => { if (client === c) resume.offered(o.token, o.keep); };
    c.onpicture = () => { if (client === c) resume.confirm(); };          // the machine is really there: from now on a broken line takes this session back (resume.js)
    c.onresumefailed = () => { if (client !== c) return; clipboard.wire.sessionEnded(); resume.refused(); setTimeout(() => start(), 0); };
    c.onclipboard = async (text) => {
      clipboard.wire.machineText(text);
      const sig = textSig(text);
      if (client !== c || order.machineCopied(sig) === 'known' || clipDir === 'to') { early.drop(); return; }          // our own on its way back, or what lay there before
      incoming.textArrived();
      if (await early.finish(text)) { order.delivered(sig); clipDiag.vmText(text.length, { ok: true, how: 'api' }); return; }
      try { const r = await copyToDevice(text); clipDiag.vmText(text.length, r); if (r.ok) order.delivered(sig); else incoming.waitText(text); } catch { incoming.waitText(text); }
    };
    c.onunknownsign = (sign) => { if (client === c) note(t('rs.js.sign_unknown', { sign }), 6000); };
    c.onclipnote = (n) => { if (client === c) { clipDiag.serverNote(n); pasteGate.note(n); } };
    c.onclipimage = (format, bytes) => { if (client === c) { early.drop(); if (clipDir !== 'to') incoming.onImage(format, bytes); } };
    c.onclipfiles = (batch, files) => { if (client !== c) return; early.drop(); const own = !!incoming.files; if (order.machineCopied(fileSig(files)) === 'new' || own || !files.length) incoming.onFiles(batch, files); };
    c.onfilestate = (st) => { if (client === c) incoming.onState(st); };
    c.onstatechange = (st) => {
      if (client !== c) return;
      if (st === 5) { keys.clear(); sizeWait.end(); }          // the line is gone: no key counts as held any more (the server lets them go on the machine)
      setTimeout(() => grab.refresh(), 0);
      if (st === 3) { spentLogin.clear(); freshTries = 0; pasteGate.connected(); order.connected(how === 'resumed'); pauseIt(); if (inBack && c.audio) c.audio.setActive(false); startSound(c); micBack(c, micKeeper.back(how === 'resumed')); try { sessionStorage.setItem('rs.here.' + spec.id, '1'); } catch { /* the question comes instead */ } if (everConnected) { reconnectedAt = Date.now(); incoming.reconnected(how === 'resumed'); }  reconnecting = false; frame.msg.release('reconnect'); everConnected = true; connectedAt = Date.now(); frameSeen = !!(display && display.drawnOnce); fixedAsked = false; followed = false; gate = new SizeGate({ settleMs: SETTLE_MS }); resume.connected(); desk.connected(); still.connected(); frame.hideMessage(); fit(); refitLater(); scheduleSize(); shown.reset(); shown.schedule(1500); c.audio.setVolume(volumeToGain(loadVolume(localStorage))); clipDiag.connected(); c.audio.connected(); c.setPaused(document.hidden); if (!panel.hasFocus()) frame.stage.focus(); agentBar.start(); }
      else if (st === 5 && !intentional && !fatal && everConnected) {
        micKeeper.lost(c.audio.micAtClose); rows.releaseMods(); resume.lost(); stopWindowBar(); reconnecting = true; frame.msg.hold('reconnect', t('rs.js.reconnecting'));
        if (resume.usable()) retryTimer = setTimeout(() => start(), resume.nextDelay());
        else if (!spec.ask && freshTries < FRESH_WAITS.length) { clipboard.wire.sessionEnded(); resume.reset(); retryTimer = setTimeout(() => start(), FRESH_WAITS[freshTries++]); }          // too long away for the kept session: a new sign-in, a few times
        else { lostForGood = true; reconnecting = false; clipboard.wire.sessionEnded(); frame.msg.release('reconnect'); frame.message(t('rs.js.lost'), [{ label: t('app.reconnect'), run: () => start(), primary: true }, back()]); }
      }
    };
    c.onerror = (err) => onError(c, err);
    c.connect(query);
  }

  function onError(c, err) {
    if (client !== c) return;
    const code = err && err.code;
    if (code === 520 && everConnected && resume.usable()) return;                   // the line broke: the close of the socket plans the next try
    // everything else is an end with a reason (signed out there, taken by another device, a refused sign-in): the try planned by the close before it must not start a new session by itself
    clearTimeout(retryTimer); resume.reset(); reconnecting = false; frame.msg.release('reconnect'); clipboard.wire.sessionEnded();
    if (code >= 800 && code <= 802) login = spentLogin.restore(login);            // "Trust" and "Forget" make a new ticket: the person does not type the password again
    else spentLogin.clear();
    if (code === 800) { fatal = true; return certWarning(err); }
    if (code === 801) { fatal = true; return certAsk(err); }
    if (code === 802) { fatal = true; return certGone(err); }
    if (isLoginError(code)) return askLogin(err.message, code);
    // 778 says the target ended the session: only when the server names the other connection as the reason is it "given to another connection"; otherwise the line to the machine was lost (fault 16)
    const gaveAway = code === 778 && err && err.message === TAKEN_OVER;
    // 803: the desktop is larger than one picture may be; the server's text is its size
    const known = code === 778 && !gaveAway ? t('rs.js.lost') : code === 803 ? t('app.err803', { size: err.message }) : ERROR_TEXT[code] ? t(ERROR_TEXT[code]) : null;
    const msg = known || (err && err.message ? serverMsg(err.message) : t('app.errConnection'));
    fatal = true;
    const allow = code === OWN_NETWORK ? allowButton(spec, (x) => note(x, 6000), () => { resume.reset(); start(); }) : [];
    frame.message(everConnected ? msg : (known || t('app.errCannotConnect', { msg })), [...allow, { label: t('app.reconnect'), run: () => { resume.reset(); start(); }, primary: !allow.length }, back()]);
  }

  function certWarning(err) {
    trustWarning(frame, {
      title: t('app.certTitle'), text: t('app.certText'), before: err.previous, now: err.fingerprint, hint: t('app.certHint'), trustLabel: t('app.certTrust'),
      onTrust: (fp) => { acceptCert = fp; fatal = false; start(); },
      onCancel: () => { spentLogin.clear(); login.password = undefined; end(t('app.certCancelled')); },
    });
  }
  // Decision 29: a first-use certificate on a target that does not sign in before the session: nothing was sent; "Trust and sign in" connects again with this fingerprint accepted.
  function certAsk(err) {
    trustWarning(frame, {
      title: t('app.certNewTitle'), text: t('app.certNewText'), before: '', now: err.fingerprint, hint: t('app.certNewHint'), trustLabel: t('app.certNewTrust'),
      onTrust: (fp) => { acceptCert = fp; fatal = false; start(); },
      onCancel: () => { spentLogin.clear(); login.password = undefined; end(t('app.certNewCancelled')); },
    });
  }
  // A certificate is remembered and the computer offers no encryption any more: nothing was sent; only "Forget" connects again, without it.
  function certGone(err) {
    trustWarning(frame, {
      title: t('app.certGoneTitle'), text: t('app.certGoneText'), before: err.previous, now: '', hint: t('app.certGoneHint'), trustLabel: t('app.certGoneForget'),
      onTrust: () => { forgetCert = err.previous; fatal = false; start(); },
      onCancel: () => { spentLogin.clear(); login.password = undefined; end(t('app.certGoneCancelled')); },
    });
  }
  function askLogin(text, code) {
    const step = code ? loginStep(code, loginTries, spec.kind) : { ask: true, text: '' };
    if (!step.ask) { fatal = true; return frame.message(step.text, [{ label: t('app.reconnect'), run: () => { loginTries = 0; start(); }, primary: true }, back()]); }
    if (code) loginTries++;
    loginForm(frame, { kind: spec.kind, user: login.username ?? spec.user, domain: login.domain ?? spec.domain, error: step.text, withUser: asksUser(code, spec.kind),
      onSubmit: (v) => { login = { password: v.password, username: v.username, domain: v.domain }; start(); }, onCancel: () => end() });
  }
  /** The session goes to its own window: this page lets go but keeps it on the server, the window takes it (kept-take.js); when the window is closed ("pin back") this page takes it again. */
  function popOut() {
    const w = window.open(popUrl(location.pathname), '_blank', popFeatures(screen));
    if (!w) return note(t('rs.js.extra_blocked'), 4000);
    popped = w; intentional = true; clearTimeout(retryTimer); generation++; clipboard.wire.sessionEnded();
    if (client) { client.onstatechange = client.onerror = null; client.disconnect(true); }
    stopWindowBar(); rows.releaseMods(); resume.reset(); frame.msg.release('reconnect');
    frame.message(t('rs.js.popped'), [{ label: t('rs.js.pinback'), primary: true, run: () => { if (popped) popped.close(); } }]);
    stopPopWatch = watchWindow({ win: w, onClosed: () => { popped = null; autoTake = true; keptAsked = false; everConnected = false; start(); } });
  }
  const back = () => ({ label: t('rs.js.back'), run: toConnections });
  /** "Am Handy weiter": this page lets go and says where it goes on; the server keeps the session, so the other device takes it where it stands (kept-take.js). */
  function elsewhere() {
    intentional = true; clearTimeout(retryTimer); generation++; still.stop();
    if (client) { client.onstatechange = client.onerror = null; client.disconnect(true); }
    stopWindowBar(); rows.releaseMods(); resume.reset(); frame.msg.release('reconnect');
    frame.message(t(phone ? 'rs.js.sm.on_pc_text' : 'rs.js.sm.on_phone_text'), [{ label: t('rs.js.sm.on_here'), primary: true, run: () => { keptAsked = false; autoTake = true; everConnected = false; start(); } }, back()]);
  }
  /** "Trennen": the connection is let go and the server keeps the session for a while; the page goes back to the start (a window of its own closes). */
  function leave() {
    intentional = true; clearTimeout(retryTimer); generation++; still.stop();
    if (client) { client.onstatechange = client.onerror = null; client.disconnect(true); }
    if (own) window.close(); else toConnections();
  }
  /** "Neu verbinden": ends this connection quietly and opens a new one (a new ticket, nothing resumed). */
  function reconnect() {
    intentional = true; clearTimeout(retryTimer); generation++; clipboard.wire.sessionEnded();
    if (client) { client.onstatechange = client.onerror = null; client.disconnect(false); }
    stopWindowBar(); rows.releaseMods(); resume.reset(); reconnecting = false; frame.msg.release('reconnect'); everConnected = false;
    start();
  }
  function end(text) {
    intentional = true; clearTimeout(retryTimer); generation++; clipboard.wire.sessionEnded();
    if (client) { client.onstatechange = client.onerror = null; client.disconnect(false); }
    still.stop(); stopWindowBar(); desk.ended(); reconnecting = false; frame.msg.release('reconnect');
    if (host && !text) { host.close(window); return; }
    frame.message(text || t('rs.js.ended'), [{ label: t('app.reconnect'), run: () => { resume.reset(); start(); }, primary: true }, back()]);
  }
  start();
}
