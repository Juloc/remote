/* =====================================================================
 * The terminal of an SSH session (PAGE-01: a terminal is script by nature). The server wrote the element .rs-session with the facts this script begins with; the terminal itself (xterm.js, the socket, the
 * one-time ticket, the warning about a host key that changed) is TerminalView, moved from JulOS (terminal.js). This file is the page's own: the frame, the toolbar and the ways a session ends.
 * The login is typed here when the connection asks each time and is sent once with the ticket; it is never stored.
 * ===================================================================== */
import { t } from './i18n.js';
import { el, readSpec, buildFrame, loginForm, newSid, door } from './session-core.js';
import { TerminalView } from './terminal.js';
import { TerminalBar } from './terminal-input.js';
import { readDeviceText } from './clipperm.js';
import { createUploader } from './term-upload.js';

const root = document.querySelector('.rs-session');
if (root) TerminalSession(root);

function TerminalSession(rootEl) {
  const spec = readSpec(rootEl);
  const frame = buildFrame(rootEl);
  const sid = newSid();
  const touch = matchMedia('(pointer: coarse)').matches;
  let vault = null, looksLikePrompt = null, promptTimer = 0, promptOn = false;
  let view = null, bar = null, login = { password: undefined, username: undefined };
  const info = el('span', 'rs-info'); frame.status.append(info); frame.status.hidden = false;

  frame.button(t('rs.js.paste'), async () => { if (!view || !view.ready) return; const text = await readDeviceText({ onHint: (h) => say(h) }); if (text) view.paste(text); view.focus(); }, { icon: 'clipboard' });
  frame.button(t('rs.js.copy'), async () => { if (view) await view.copy(); }, { icon: 'copy' });
  frame.button(t('rs.js.search'), () => { if (view) view.openSearch(); }, { icon: 'search' });
  frame.button('A−', () => { if (view) view.zoom(-1); });
  frame.button('A+', () => { if (view) view.zoom(1); });
  if (rootEl.dataset.vault) mountTheVault(frame.button(vaultLabel(), () => {}, { icon: 'key' }));
  if (rootEl.requestFullscreen) frame.button(t('rs.js.fullscreen'), () => { if (document.fullscreenElement) document.exitFullscreen(); else rootEl.requestFullscreen().catch(() => {}); }, { icon: 'maximize' });
  frame.button(t('rs.js.disconnect'), () => end(), { icon: 'x', wide: true });

  /** The vault (Vaultwarden): the button and the popover; a password is typed as the UTF-8 bytes of the text, which the shell takes as it is. */
  function vaultLabel() { return document.getElementById('vt-texts')?.getAttribute('data-t-vt-button') ?? ''; }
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
  }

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

  const say = (text) => { info.textContent = text || ''; };
  const uploader = createUploader({ get view() { return view; }, say });

  function start() {
    if (spec.ask && login.password === undefined) return ask('');
    frame.hideMessage();
    if (view) { view.destroy(); view = null; }
    if (bar) { bar.destroy?.(); bar = null; }
    say(t('rs.js.connecting'));
    view = new TerminalView({
      conn: { id: spec.id, name: spec.name }, sid, container: frame.stage, password: login.password, username: login.username, externalKeyboard: false, onOutput: watchPrompt, onFiles: (files, o) => uploader.upload(files, o), onFileResult: (i) => uploader.results(i),
      onState: onState, onTitle: (text) => { if (text) document.title = text + ' · ' + spec.name; }, onAuthExpired: () => frame.message(t('rs.js.session_ended'), [back()]),
    });
    login.password = undefined;       // the view holds it for this one try; a retry asks again
    bar = new TerminalBar({ view, container: frame.stage, program: spec.program, touch });
    view.connect();
  }

  function onState(state, i) {
    if (state === 'connected') { frame.hideMessage(); say(i && i.fingerprint ? t('rs.js.host_key') + ' ' + i.fingerprint : t('rs.js.connected')); view.focus(); return; }
    if (state === 'connecting') { say(t('rs.js.connecting')); return; }
    if (i && i.dialog) return;                                    // the host-key warning of the view is on the screen
    say(t('rs.js.ended_short'));
    frame.message(i && i.message ? i.message : t('rs.js.ended'), [{ label: t('app.reconnect'), run: () => { login = { password: undefined, username: undefined }; start(); }, primary: true }, back()]);
  }

  function ask(error) {
    loginForm(frame, { kind: 'ssh', user: login.username ?? spec.user, error, withUser: true,
      onSubmit: (v) => { login = { password: v.password, username: v.username || undefined }; start(); }, onCancel: () => end() });
  }
  const back = () => ({ label: t('rs.js.back'), run: () => { location.href = '/connections'; } });
  function end() {
    if (view) { view.disconnect(); view.destroy(); view = null; }
    say(t('rs.js.ended_short'));
    frame.message(t('rs.js.ended'), [{ label: t('app.reconnect'), run: () => { login = { password: undefined, username: undefined }; start(); }, primary: true }, back()]);
  }
  addEventListener('pagehide', () => { if (view) view.disconnect(); });
  start();
}
