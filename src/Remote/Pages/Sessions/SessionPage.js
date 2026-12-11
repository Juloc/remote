/* =====================================================================
 * The picture of an RDP or VNC session (PAGE-01: a remote picture is script by nature). The server wrote the element .rs-session with the facts this script begins with (id, kind, whether a login is typed here);
 * everything else comes from the doors of the app: POST /api/remote/ticket gives the one-time ticket (the login stays on the server), the WebSocket /api/remote/screen carries the picture. The engine and the
 * protocol are moved from JulOS (stream.js and its modules); this file is the page's own, written new: the frame, the toolbar, the keyboard and the ways a session ends.
 * ===================================================================== */
import { t, tk } from './i18n.js';
import { el, readSpec, buildFrame, postTicket, loginForm, trustWarning, newSid, door } from './session-core.js';
import { cursorInfo, watchForTextField } from './cursor-info.js';
import { fitPicture, toRemote } from './fit.js';
import { SizeGate, waitsForFirstFrame, remoteSize, loadK, saveK, defaultK, clampK, ZOOM_PERCENTS, zoomPercent, kForPercent, loadQuality, saveQuality } from './sizegate.js';
import { createMenus } from './menu.js';
import { WindowBar } from './winbar.js';
import { groupWindows, clickAction, iconSrc, panelFromWorkarea } from './remote-apps.js';
import { normalizeTb, vmSize } from './taskbar-geom.js';
import { StreamClient } from './stream.js';
import { MouseInput } from './mouse.js';
import { KS, charKeysym, parseChord } from './keys-shortcuts.js';
import { StatusBar } from './statusbar.js';
import { Resume } from './resume.js';
import { nextQuality, qualityOf, normalizeQuality } from './perf.js';
import { readDeviceText, copyToDevice } from './clipperm.js';
import { serverMsg } from './i18n-errors.js';
import { KbSync } from './kb-input.js';
import { loginStep, isLoginError } from './login.js';
import { attachTouch } from './touch-session.js';
import { KeyRows } from './key-rows.js';
import { createSender } from './remote-send.js';
import { filesFromTransfer } from './clip-send.js';

const ERROR_TEXT = { 513: tk('app.err513'), 514: tk('app.err514'), 515: tk('app.err515'), 519: tk('app.err519'), 520: tk('app.err520'), 769: tk('app.err769'), 770: tk('app.err770'), 777: tk('app.err777'), 778: tk('app.err778'), 779: tk('app.err779') };
const NAMED = { Enter: KS.enter, Backspace: KS.backspace, Tab: KS.tab, Escape: KS.esc, ArrowLeft: KS.left, ArrowRight: KS.right, ArrowUp: KS.up, ArrowDown: KS.down, Delete: KS.delete, Home: KS.home, End: KS.end, PageUp: KS.pageup, PageDown: KS.pagedown, Insert: KS.insert, ContextMenu: KS.menu, PrintScreen: KS.print };
for (let i = 1; i <= 12; i++) NAMED['F' + i] = KS['f' + i];
const MODS = { ShiftLeft: 0xffe1, ShiftRight: 0xffe2, ControlLeft: 0xffe3, ControlRight: 0xffe4, AltLeft: 0xffe9, AltRight: 0xffea, MetaLeft: 0xffeb, MetaRight: 0xffec, AltGraph: 0xfe03 };
const COMBOS = ['alt+tab', 'alt+f4', 'ctrl+shift+esc', 'win', 'win+d', 'win+e', 'win+r'];
const SIZES = ['', '1280x720', '1600x900', '1920x1080'];

const root = document.querySelector('.rs-session');
if (root) RemoteSession(root);

function RemoteSession(rootEl) {
  const spec = readSpec(rootEl);
  const frame = buildFrame(rootEl);
  const sid = newSid();
  const resume = new Resume();
  const status = new StatusBar(frame.status);
  const held = new Map();             // e.code -> the keysym that went down (the same one comes up, whatever shift does meanwhile)
  const kbSync = new KbSync();
  let client = null, display = null, mouse = null, scale = 1, fixed = null;
  let cutTb = null, barOn = true, winSig = '', winPrev = [], winMenu = null;       // the machine's own panel cut out of the picture; the window bar shown
  let k = 1, lastSent = { w: 0, h: 0 }, gate = new SizeGate({ settleMs: 250 }), connectedAt = 0, frameSeen = false, fixedAsked = false;
  let login = { password: undefined, username: undefined, domain: undefined };
  let everConnected = false, intentional = false, fatal = false, loginTries = 0, acceptCert = null, quality = 'auto', retryTimer = 0, generation = 0;
  let clipText = '', clipEl = null;
  const touch = attachTouch({ getK: () => k, setK: (v) => setK(v), resetK: () => setK(defaultK({ fine: fine(), wide: fine() })), stage: frame.stage, view: frame.view, getClient: () => client, getDisplay: () => display, onTap: () => textFieldTapped(), say: (text) => note(text) });
  const sender = createSender({ root: rootEl, getClient: () => client, say: (text) => note(text) });
  const coarse = matchMedia('(pointer: coarse)').matches;
  let cursor = { ibeam: false }, stopWatch = null;

  const wsUrl = () => (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/api/remote/screen';
  const fine = () => { try { return matchMedia('(pointer: fine)').matches && matchMedia('(min-width: 1000px)').matches; } catch { return false; } };
  k = loadK(localStorage, spec.id, defaultK({ fine: fine(), wide: fine() }));      // remote pixels per screen pixel, kept per connection
  quality = loadQuality(localStorage, spec.id, normalizeQuality); status.setQuality(quality);
  // the size to ask for: the stage (layout size) x devicePixelRatio x k; a fixed resolution is exactly that, after every change of the window
  const stageSize = () => { const f = fixed || parseSize(spec.resolution); return f || vmSize(remoteSize({ stage: { w: frame.stage.offsetWidth, h: frame.stage.offsetHeight }, dpr: devicePixelRatio || 1, k }), cutTb); };
  const parseSize = (s) => { const m = /^(\d+)x(\d+)$/.exec(s || ''); return m ? { w: +m[1], h: +m[2] } : null; };

  /* ---------- the slim row of menus (a computer) or the one menu button (a phone) ---------- */
  rootEl.classList.add('rs-full');
  rootEl.classList.toggle('rs-phone', coarse);
  const menus = createMenus(frame.bar, { onClose: () => frame.stage.focus() });
  const groups = [
    { label: t('rs.js.m_connection'), items: () => [
      { label: t('rs.js.disconnect'), run: () => end() },
      { label: t('rs.js.back'), run: () => { location.href = '/connections'; } },
      ...(rootEl.requestFullscreen ? [{ label: t('rs.js.fullscreen'), checked: !!document.fullscreenElement, run: () => { if (document.fullscreenElement) document.exitFullscreen(); else rootEl.requestFullscreen().catch(() => {}); } }] : []),
    ] },
    { label: t('rs.js.keys'), items: () => [
      { label: t('rs.js.cad'), run: () => chord('ctrl+alt+delete') },
      ...(coarse ? [] : [{ label: t('rs.js.keys'), run: toggleKeys }]),
      { label: t('rs.js.device_keyboard'), run: () => kbInput.focus() },
    ] },
    { label: t('rs.js.m_combos'), items: () => COMBOS.map((c) => ({ label: c, run: () => chord(c) })) },
    { label: t('rs.js.m_view'), items: () => [
      { head: t('rs.js.zoom') },
      ...ZOOM_PERCENTS.map((p) => ({ label: p + ' %', checked: zoomPercent(k) === p, run: () => setK(kForPercent(p)) })),
      { head: t('rs.js.resolution') },
      ...SIZES.map((s) => ({ label: s || t('rs.js.res_window'), checked: (fixed ? `${fixed.w}x${fixed.h}` : '') === s, run: () => { fixed = parseSize(s); fixedAsked = false; pushSize(true); fit(); } })),
      { sep: true },
      { label: t('rs.js.quality') + ': ' + qualityOf(quality).label, run: () => { quality = nextQuality(quality); saveQuality(localStorage, spec.id, quality); status.setQuality(quality); if (client) client.setQuality(quality); } },
      { label: t('rs.js.speed'), checked: status.on, run: () => status.show(!status.on) },
    ] },
    { id: 'windows', label: t('rs.js.m_windows'), items: () => !wb.state.available ? [] : [
      { label: t('rs.js.wb_show'), checked: barOn, run: () => { barOn = !barOn; winSig = ''; renderWindows(wb.state); syncPanelCut(wb.state); } },
      { label: t('rs.js.wb_desktop'), checked: wb.state.mode !== 'apps', run: () => setMode('desktop') },
      { label: t('rs.js.wb_apps'), checked: wb.state.mode === 'apps', run: () => setMode('apps') },
    ] },
    { label: t('rs.js.sound'), items: () => [{ label: t('rs.js.sound'), checked: !!(client && client.audio && client.audio.wanted), run: toggleSound }] },
    { label: t('rs.js.m_more'), items: () => [
      { label: t('rs.js.clipboard'), run: toggleClipboard },
      { label: t('rs.js.l_file'), run: () => sender.pickFiles() },
      { label: t('rs.js.l_photo'), run: () => sender.pickPhoto() },
      ...(coarse ? [{ label: t('rs.js.touch'), run: () => touch.openSettings() }] : []),
    ] },
  ];
  if (coarse) menus.addAll(t('rs.js.menu'), groups.filter((g) => g.label !== t('rs.js.sound')));
  else for (const g of groups) { const b = menus.add(g.label, g.items); if (g.id === 'windows') { winMenu = b.parentElement; winMenu.hidden = true; } }
  if (rootEl.dataset.vault) mountTheVault(frame.button(vaultLabel(), () => {}, { icon: 'key' }));

  /* ---------- the window bar: the windows of the machine as chips (the agent of the machine tells them; without an agent nothing shows) ---------- */
  const winsEl = el('div', 'rs-wins'); winsEl.hidden = true; frame.bar.append(winsEl);
  const agent = async (op, extra) => {
    const r = await door('POST', '/api/remote/agent', { connection: spec.id, op, ...extra });
    if (!r.ok || !r.data) return null;
    let body = null; try { body = r.data.body ? JSON.parse(r.data.body) : null; } catch { /* no body */ }
    return { available: !!r.data.available, body };
  };
  const wb = new WindowBar({ call: agent, connected: () => !!client && client.connected, visible: () => !document.hidden, onChange: (st) => { renderWindows(st); syncPanelCut(st); } });
  const winCall = async (op, extra) => { await agent(op, extra); setTimeout(() => wb.poll(), 400); };
  const setMode = (mode) => winCall('mode', { mode });
  function renderWindows(st) {
    if (winMenu) winMenu.hidden = !st.available;
    if (!st.available || !barOn) { menus.closeIn(winsEl); winsEl.hidden = true; winsEl.replaceChildren(); winSig = ''; return; }
    // rebuilt only when something changed: a rebuild every 2 s would throw the scroll position away and eat a tap that has begun
    const sig = st.mode + '|' + (st.apps ? st.apps.length : -1) + '|' + st.windows.map((w) => [w.id, w.active ? 1 : 0, w.minimized ? 1 : 0, w.title, w.app, w.class, (w.icon || '').length].join(':')).join('|');
    if (!winsEl.hidden && sig === winSig) return;
    winSig = sig;
    const keep = winsEl.scrollLeft;
    menus.closeIn(winsEl);                                  // a list that hangs under a chip that is about to go would point at nothing
    winsEl.hidden = false; winsEl.replaceChildren();
    const groups = groupWindows(st.windows, st.apps, [], winPrev); winPrev = groups.map((g) => g.key);
    for (const g of groups) {
      const n = g.windows.length;
      const c = el('button', 'rs-chip' + (g.active ? ' active' : '') + (n && g.windows.every((w) => w.minimized) ? ' min' : '')); c.type = 'button'; c.setAttribute('aria-label', String(g.name).slice(0, 40)); c.title = String(g.name).slice(0, 80);
      const src = iconSrc(g.icon);
      if (src) { const img = el('img'); img.alt = ''; img.src = src; c.append(img); }
      c.append(el('span', '', String(g.name).slice(0, 40)));
      if (n > 1) c.append(el('b', 'cnt', String(n)));
      c.addEventListener('pointerdown', (e) => e.preventDefault());
      c.addEventListener('click', () => groupClick(g, c));
      winsEl.append(c);
    }
    const add = el('button', 'rs-chip add', '+'); add.type = 'button'; add.setAttribute('aria-label', t('rs.js.wb_add')); add.title = t('rs.js.wb_add');
    add.addEventListener('pointerdown', (e) => e.preventDefault());
    add.addEventListener('click', async () => {
      const apps = await wb.loadApps(); renderWindows(wb.state);       // the list of programs is part of the signature: rebuild first (that closes a list), then open ours under the new button
      const anchor = winsEl.querySelector('.rs-chip.add') || add;
      const list = [...apps].sort((a, b) => a.name.localeCompare(b.name)).slice(0, 80);
      menus.popup(anchor, list.length ? list.map((a) => ({ label: a.name.slice(0, 60), run: () => winCall('launch', { app: a.id }) })) : [{ label: t('rs.js.wb_none'), disabled: true, run: () => {} }]);
    });
    winsEl.append(add);
    winsEl.scrollLeft = keep;
  }
  /** A tap on a chip does what a click in the old dock did: start, bring to the front, minimize, or list the windows. */
  function groupClick(g, anchor) {
    const w = g.windows[0], max = wb.state.mode === 'apps' ? { maximize: true } : {};
    switch (clickAction(g)) {
      case 'launch': if (g.appId) winCall('launch', { app: g.appId }); break;
      case 'activate': winCall('activate', { id: String(w.id), ...max }); break;
      case 'minimize': winCall('minimize', { id: String(w.id) }); break;
      default: menus.popup(anchor, g.windows.map((x) => ({ label: (x.title || g.name).slice(0, 60), checked: x.active, run: () => winCall('activate', { id: String(x.id), ...max }) })));
    }
  }
  /** The machine's own panel is replaced by the bar: cut it out of the picture by the work area the agent reports (the machine is then asked for the window plus the strip). */
  function syncPanelCut(st) {
    const next = barOn && st.available ? normalizeTb(panelFromWorkarea(st.workarea)) : null;
    if (next && cutTb && next.side === cutTb.side && Math.abs(next.p - cutTb.p) <= 1) return;       // a pixel of rounding is no new cut
    if (!next && !cutTb) return;
    cutTb = next; fit(); scheduleSize();
  }
  const stopWindowBar = () => { wb.stop(); menus.closeIn(winsEl); winsEl.hidden = true; winsEl.replaceChildren(); winSig = ''; if (winMenu) winMenu.hidden = true; };

  /* ---------- the vault (Vaultwarden): the button, the popover, typing a password into this session without dead keys ---------- */
  function vaultLabel() { return document.getElementById('vt-texts')?.getAttribute('data-t-vt-button') ?? ''; }
  async function mountTheVault(button) {
    const d = rootEl.dataset;
    const { mountVault } = await import('./vault-ui.js');
    mountVault({
      root: rootEl, button, stage: frame.stage, stripMode: 'always',
      config: { origin: d.vault, host: d.host || '', port: Number(d.port) || 0, kind: spec.kind, user: spec.user, itemId: d.vaultItem || '', name: spec.name },
      target: { connected: () => !!client && client.connected, type: async (text) => !!client && client.connected && (await client.typeText(text)), focus: () => frame.stage.focus() },
      remember: async (id) => (await door('POST', '/api/remote/vault-item', { connection: spec.id, item: id || '' })).ok,
    });
  }

  /* ---------- keys, clipboard, resolution, sound ---------- */
  function chord(text) {
    if (!client || !client.connected) return;
    const syms = parseChord(text);
    syms.forEach((s) => client.sendKeyEvent(true, s));
    [...syms].reverse().forEach((s) => client.sendKeyEvent(false, s));
  }
  function toggleKeys() {
    if (frame.panelOpen()) return frame.closePanel();
    frame.openPanel(rows.root);
  }
  function toggleClipboard() {
    if (frame.panelOpen()) return frame.closePanel();
    const box = el('div', 'rs-clip');
    clipEl = el('textarea', 'rs-clip-text'); clipEl.rows = 4; clipEl.value = clipText; clipEl.spellcheck = false; clipEl.setAttribute('aria-label', t('rs.js.clipboard'));
    const row = el('div', 'rs-actions');
    const send = el('button', 'rs-btn primary', t('rs.js.clip_send')); send.type = 'button';
    send.addEventListener('click', () => { sendClip(clipEl.value); });
    const read = el('button', 'rs-btn', t('rs.js.clip_paste')); read.type = 'button';
    read.addEventListener('click', async () => { const text = await readDeviceText({ onHint: (h) => note(h) }); if (text) { clipEl.value = text; sendClip(text); } });
    const copy = el('button', 'rs-btn', t('rs.js.clip_copy')); copy.type = 'button';
    copy.addEventListener('click', async () => { note((await copyToDevice(clipEl.value)) ? t('rs.js.clip_copied') : t('rs.js.clip_copy_failed')); });
    row.append(send, read, copy); box.append(clipEl, row);
    frame.openPanel(box, () => { clipEl = null; });
  }
  function sendClip(text) {
    const r = client ? client.sendClipboardText(text) : 'offline';
    note(t('rs.js.clip_' + r));
  }
  async function toggleSound() {
    if (!client) return;
    const a = client.audio;
    if (!a.supported) return note(t('rs.js.no_audio'));
    if (a.wanted) { a.disable(); } else { await a.enable(); }
  }
  let noteTimer = 0;
  function note(text) { frame.status.hidden = false; frame.status.dataset.note = text; const n = el('span', 'rs-note', text); frame.status.prepend(n); clearTimeout(noteTimer); noteTimer = setTimeout(() => { n.remove(); delete frame.status.dataset.note; if (!status.on) frame.status.hidden = true; }, 3500); }

  /* ---------- the keyboard of a phone: a field that holds no text, so the keys of the device reach the remote machine ---------- */
  const kbInput = el('input', 'rs-kbin'); kbInput.type = 'text'; kbInput.autocomplete = 'off'; kbInput.autocapitalize = 'off'; kbInput.spellcheck = false; kbInput.setAttribute('aria-label', t('rs.js.device_keyboard'));
  rootEl.append(kbInput);
  kbInput.addEventListener('input', (e) => {
    const r = kbSync.feed(kbInput.value, { composing: e.isComposing });
    if (!client) return;
    for (let i = 0; i < r.back; i++) tap(KS.backspace);
    for (const ch of r.add) tap(charKeysym(ch));
    if (r.reset) { kbInput.value = ''; kbSync.clear(); }
  });
  kbInput.addEventListener('keydown', (e) => { if (e.key in NAMED && !e.isComposing) { e.preventDefault(); tap(NAMED[e.key]); if (e.key === 'Enter') { kbInput.value = ''; kbSync.clear(); } } });
  /** A tap on a phone: when the pointer of the machine is the text pointer (now, or within 1.6 s) the keyboard of the device opens, as in JulOS 0.37. */
  function textFieldTapped() {
    if (!coarse) return;
    if (stopWatch) stopWatch();
    if (document.activeElement === kbInput) return;
    if (cursor.ibeam) { kbInput.blur(); kbInput.focus(); return; }
    stopWatch = watchForTextField({ isIbeam: () => cursor.ibeam, active: () => !!client && client.connected && document.activeElement !== kbInput, open: () => kbInput.focus() });
  }
  function tap(sym) { if (client) { client.sendKeyEvent(true, sym); client.sendKeyEvent(false, sym); } }

  /* ---------- the key rows (keys, combos, hold keys, own keys; kept in this browser) ---------- */
  const rows = new KeyRows({
    kind: 'desktop', connId: spec.id, say: (text) => note(text),
    down: (sym) => { if (client) client.sendKeyEvent(true, sym); }, up: (sym) => { if (client) client.sendKeyEvent(false, sym); },
    actions: {
      keyboard: () => { frame.closePanel(); kbInput.focus(); },
      pastetext: async () => { const text = await readDeviceText({ onHint: (h) => note(h) }); if (text) { sendClip(text); chord('ctrl+v'); } },
      clip: () => { frame.closePanel(); toggleClipboard(); },
      sendfile: () => { frame.closePanel(); sender.pickFiles(); },
      photo: () => { frame.closePanel(); sender.pickPhoto(); },
      fullscreen: () => { if (document.fullscreenElement) document.exitFullscreen(); else if (rootEl.requestFullscreen) rootEl.requestFullscreen().catch(() => {}); },
    },
  });

  if (coarse) { rows.open = ''; rows.paint(); frame.dock.append(rows.root); }          // a phone: the key rows stay docked under the picture (a fixed height: the picture is never resized by it)

  /* ---------- the keyboard of a computer ---------- */
  frame.stage.addEventListener('keydown', (e) => {
    if (!client || !client.connected || e.isComposing) return;
    const sym = MODS[e.code] || NAMED[e.key] || (e.key.length > 0 && [...e.key].length === 1 ? charKeysym(e.key) : 0);
    if (!sym) return;
    if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'v') return;    // the paste event brings the text itself
    e.preventDefault();
    if (!held.has(e.code)) held.set(e.code, sym);
    client.sendKeyEvent(true, held.get(e.code));
  });
  frame.stage.addEventListener('keyup', (e) => {
    const sym = held.get(e.code);
    if (sym === undefined || !client) return;
    e.preventDefault(); held.delete(e.code); client.sendKeyEvent(false, sym);
  });
  frame.stage.addEventListener('paste', (e) => { const files = e.clipboardData && e.clipboardData.files; if (files && files.length && client) { e.preventDefault(); sender.sendFiles(files); return; } const text = e.clipboardData && e.clipboardData.getData('text'); if (text && client) { e.preventDefault(); sendClip(text); chord('ctrl+v'); } });
  frame.stage.addEventListener('blur', () => { if (client) client.releaseAll(); held.clear(); rows.releaseMods(); });
  frame.stage.addEventListener('contextmenu', (e) => e.preventDefault());
  const hasFiles = (e) => e.dataTransfer && [...(e.dataTransfer.types || [])].includes('Files');
  frame.stage.addEventListener('dragover', (e) => { if (hasFiles(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
  frame.stage.addEventListener('drop', async (e) => { if (!hasFiles(e)) return; e.preventDefault(); const { items, skipped } = await filesFromTransfer(e.dataTransfer); if (skipped.length) note(t('rs.js.send.unreadable', { list: skipped.slice(0, 2).join(', ') })); if (items.length) sender.send(items); });

  /* ---------- the picture ---------- */
  function fit() {
    if (!display) return;
    const w = display.getWidth(), h = display.getHeight(); if (!w || !h) return;
    // the layout size, not the box on the screen: a transform reports no size event and the box of a scaled stage would be too small
    const f = fitPicture({ stage: { w: frame.stage.offsetWidth, h: frame.stage.offsetHeight }, pic: { w, h }, dpr: devicePixelRatio || 1, fixed: !!(fixed || spec.resolution), tb: cutTb });
    scale = f.scale;
    display.scale(scale);
    touch.fitted(f.x, f.y);
  }
  /** The zoom of the machine's display: another k asks for another resolution (a fixed resolution has none), kept per connection. */
  function setK(v) {
    if (fixed || spec.resolution) return note(t('rs.js.zoom_fixed'));
    k = clampK(v); saveK(localStorage, spec.id, k);
    note(t('app.displayPct', { p: zoomPercent(k) }));
    scheduleSize();
  }
  // When the size really goes out is decided by the SizeGate (sizegate.js): only a real difference, settled, at most once a second, with a brake, and nothing before the first frame.
  let sizeTimer = 0;
  function scheduleSize(delay = 250) { if (client) gate.observe(Date.now(), stageSize()); clearTimeout(sizeTimer); sizeTimer = setTimeout(() => pushSize(), delay); }
  function pushSize(force = false) {
    if (!client || !client.connected || document.hidden) return;
    const now = Date.now();
    if (waitsForFirstFrame(now, connectedAt, frameSeen)) return scheduleSize();
    const want = stageSize(), pinned = fixed || parseSize(spec.resolution);
    // a fixed resolution: a resumed session (or a target that did not take it) may still have the old size; ask once per connection, then never again
    if (pinned && !fixedAsked && display && display.getWidth() && (display.getWidth() !== want.w || display.getHeight() !== want.h)) { fixedAsked = true; gate.sent(now); lastSent = want; client.sendSize(want.w & 0xffff, want.h & 0xffff); return; }
    const d = gate.decide(now, want, lastSent, { force });
    if (d.action === 'skip') return;
    if (d.action === 'wait') return scheduleSize(d.delay);
    gate.sent(now); lastSent = want; client.sendSize(want.w & 0xffff, want.h & 0xffff);
  }
  if (typeof ResizeObserver === 'function') new ResizeObserver(() => { fit(); if (!fixed && !spec.resolution) scheduleSize(); }).observe(frame.stage);
  document.addEventListener('visibilitychange', () => { if (client) client.setPaused(document.hidden); status.setActive(!document.hidden); if (!document.hidden) scheduleSize(); });
  addEventListener('pagehide', () => { rows.releaseMods(); if (client) client.disconnect(true); });

  /* ---------- opening and keeping the session ---------- */
  async function start() {
    const gen = ++generation;
    clearTimeout(retryTimer);
    fatal = false; intentional = false;
    if (!(await StreamClient.supported())) return frame.message(t('app.errNoDecoder'), [back()]);
    if (spec.ask && login.password === undefined && !resume.usable()) return askLogin('');
    frame.message(t('app.connecting'), [], true);
    let ticket = null, query;
    if (resume.usable() && everConnected) query = 'resume=' + encodeURIComponent(resume.token);
    else {
      const size = stageSize(); lastSent = size;
      const got = await postTicket({ connection: spec.id, sid, password: login.password || undefined, username: login.username, domain: login.domain, width: size.w, height: size.h, acceptCert: acceptCert || undefined });
      acceptCert = null;
      if (gen !== generation) return;
      if (!got.ok) {
        if (got.status === 401) return frame.message(got.message, [back()]);
        if (got.code === 'session.password_needed') return askLogin('');
        return frame.message(got.message, [{ label: t('app.reconnect'), run: () => start(), primary: true }, back()]);
      }
      ticket = got.data.ticket; query = 'ticket=' + encodeURIComponent(ticket);
      login.password = undefined;      // spent: the ticket holds it on the server now (the next retry asks again, or the connection's own is used)
    }
    open(query, ticket ? '' : 'resumed');
  }

  function open(query, how) {
    const was = client;
    if (was) { was.onstatechange = was.onerror = null; was.disconnect(true); }
    const c = client = new StreamClient(wsUrl(), 'de', { keysyms: spec.kind === 'vnc', display: display || undefined, resumed: how === 'resumed' });
    display = c.getDisplay();
    display.showCursor(true);          // the pointer of the remote machine is drawn by the page: the browser's own one is hidden over the picture
    display.oncursor = (canvas, hx, hy) => { cursor = cursorInfo(canvas, hx, hy); };
    display.onfirstframe = () => { if (client === c) { frameSeen = true; scheduleSize(0); } };
    c.quality = quality; status.attach(c);
    if (display.getElement().parentNode !== frame.view) frame.view.append(display.getElement());
    display.onresize = () => fit();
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
    c.onresumefailed = () => { if (client !== c) return; resume.refused(); setTimeout(() => start(), 0); };
    c.onclipboard = (text) => { clipText = text; if (clipEl) clipEl.value = text; copyToDevice(text).catch(() => {}); };
    c.onstatechange = (st) => {
      if (client !== c) return;
      if (st === 3) { everConnected = true; connectedAt = Date.now(); frameSeen = !!(display && display.drawnOnce); fixedAsked = false; gate = new SizeGate({ settleMs: 250 }); resume.connected(); frame.hideMessage(); fit(); scheduleSize(); c.audio.connected(); c.setPaused(document.hidden); frame.stage.focus(); if (rootEl.dataset.machine === '1') wb.start(); }
      else if (st === 5 && !intentional && !fatal && everConnected) {
        rows.releaseMods(); resume.lost(); stopWindowBar(); frame.message(t('rs.js.reconnecting'), [], true);
        if (resume.usable()) retryTimer = setTimeout(() => start(), resume.nextDelay());
        else frame.message(t('rs.js.lost'), [{ label: t('app.reconnect'), run: () => start(), primary: true }, back()]);
      }
    };
    c.onerror = (err) => onError(c, err);
    c.connect(query);
  }

  function onError(c, err) {
    if (client !== c) return;
    const code = err && err.code;
    if (code === 520 && everConnected && resume.usable()) return;                   // the line broke: the close of the socket plans the next try
    if (code === 800) { fatal = true; return certWarning(err); }
    if (isLoginError(code)) return askLogin(err.message, code);
    const known = ERROR_TEXT[code] ? t(ERROR_TEXT[code]) : null;
    const msg = known || (err && err.message ? serverMsg(err.message) : t('app.errConnection'));
    fatal = true;
    frame.message(everConnected ? msg : (known || t('app.errCannotConnect', { msg })), [{ label: t('app.reconnect'), run: () => { resume.reset(); start(); }, primary: true }, back()]);
  }

  function certWarning(err) {
    trustWarning(frame, {
      title: t('app.certTitle'), text: t('app.certText'), before: err.previous, now: err.fingerprint, hint: t('app.certHint'), trustLabel: t('app.certTrust'),
      onTrust: (fp) => { acceptCert = fp; fatal = false; start(); },
      onCancel: () => end(t('app.certCancelled')),
    });
  }
  function askLogin(text, code) {
    const step = code ? loginStep(code, loginTries, spec.kind) : { ask: true, text: '' };
    if (!step.ask) { fatal = true; return frame.message(step.text, [{ label: t('app.reconnect'), run: () => { loginTries = 0; start(); }, primary: true }, back()]); }
    if (code) loginTries++;
    loginForm(frame, { kind: spec.kind, user: login.username ?? spec.user, domain: login.domain ?? spec.domain, error: step.text, withUser: spec.kind !== 'vnc',
      onSubmit: (v) => { login = { password: v.password, username: v.username, domain: v.domain }; start(); }, onCancel: () => end() });
  }
  const back = () => ({ label: t('rs.js.back'), run: () => { location.href = '/connections'; } });
  function end(text) {
    intentional = true; clearTimeout(retryTimer); generation++;
    if (client) { client.onstatechange = client.onerror = null; client.disconnect(false); }
    status.dispose(); stopWindowBar();
    frame.message(text || t('rs.js.ended'), [{ label: t('app.reconnect'), run: () => { resume.reset(); start(); }, primary: true }, back()]);
  }
  start();
}
