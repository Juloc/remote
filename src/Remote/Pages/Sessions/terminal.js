/* =====================================================================
 * JulOS – natives SSH-Terminal
 *  Echter Text im Browser (xterm.js, lokal in lib/xterm): Auswahl, Kopieren, Einfuegen, Scrollback, scharfe Schrift.
 *  Der Server haelt die SSH-Verbindung (/api/remote/ssh, Protokoll siehe SshProtocol.cs); hier geht nur Text und Groesse hin und her.
 *  Eine TerminalView ist die Ansicht fuer eine Verbindung vom Typ "terminal" und kennt app.js nicht: sie bekommt einen Container
 *  und meldet ihren Zustand ueber Rueckrufe. Die Sondertasten-Leiste ruft sendKeyEvent(gedrueckt, X11-Keysym) wie beim Desktop-Client.
 * ===================================================================== */

import { t } from './i18n.js';
import { serverMsg, bodyMsg } from './i18n-errors.js';
import { noticeTexts } from './terminal-programs.js';
import { LinkHealth, PROBE_MS } from './link-health.js';
import { parseOsc7, sameHost, quotePaths, chooseClipboard } from './term-paste.js';
import { createUnder } from './term-under.js';
import { asksPassword } from './vault-phone-logic.js';
import { termKey, wheelZoom, findInLines, parseOsc52, pasteNeedsConfirm } from './term-keys.js';
import { createTermKeyboard, KEYS } from './term-kb.js';
import { loadInputMode, inputTypeOf } from './kb-mode.js';

let libPromise = null;
/** xterm.js erst beim ersten Terminal laden (das Handy braucht es sonst nicht). */
function loadLib() {
  libPromise ??= (async () => {
    (await import('./xterm-csp.js')).install();           // before xterm.js: its styles must not be inline (SEC-02, fault 3)
    const [x, fit, gl, uni] = await Promise.all([
      import('./xterm.js'), import('./addon-fit.js'), import('./addon-webgl.js'), import('./addon-unicode11.js'),
    ]);
    return { Terminal: x.Terminal, FitAddon: fit.FitAddon, WebglAddon: gl.WebglAddon, Unicode11Addon: uni.Unicode11Addon };
  })().catch((e) => { libPromise = null; throw e; });
  return libPromise;
}

// Protokoll (siehe SshProtocol.cs)
const TO = { data: 1, resize: 2, ping: 3, pause: 4, resume: 5, background: 10, end: 11 };   // background + 1 byte (1 = the page is hidden: the browser slows its timers, the server waits longer for a sign of life)
const FROM_FILE = 6;                // the result of a file put on the host (term-upload.js)
const FROM = { data: 1, ready: 2, end: 3, pong: 4, session: 5, replay: 7 };      // session: the server keeps this shell without a browser; replay: what it kept, once (docs/SESSION-KEEP.md)   // "Bereit" mit link = 1: der Server beantwortet Pings (TO.ping mit 4 Byte Nummer) mit pong; ohne link sendet der Browser nichts davon (alter Server)
const END_HOSTKEY = 800, END_SESSION_EXPIRED = 802;
const MAX_FRAME = 16 * 1024;                          // Eingaben werden in Stuecken dieser Groesse gesendet (der Server nimmt bis 64 kB)
const HIGH_WATER = 256 * 1024, LOW_WATER = 64 * 1024; // so viel unverarbeitete Ausgabe, dann bittet der Browser den Server um Pause

const FONT = '"JetBrains Mono", "Cascadia Mono", "Cascadia Code", "SF Mono", "Roboto Mono", "DejaVu Sans Mono", "Liberation Mono", Menlo, Consolas, "Noto Sans Mono", monospace';
const store = {
  get(k, d) { try { const v = localStorage.getItem('pd.' + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('pd.' + k, JSON.stringify(v)); } catch { /* ignorieren */ } },
};
const enc = new TextEncoder();
const DEFAULT_FONT = 14;
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

/* ---------- Tasten: X11-Keysym (wie in app.js) -> Bytes fuer das Terminal ---------- */
const MODKEY = { 0xffe1: 'shift', 0xffe2: 'shift', 0xffe3: 'ctrl', 0xffe4: 'ctrl', 0xffe9: 'alt', 0xffea: 'alt', 0xffeb: 'meta', 0xffec: 'meta' };
// CSI-Tasten: [Endbuchstabe] oder [Zahl, '~']
const CSI_KEYS = {
  0xff51: ['D'], 0xff52: ['A'], 0xff53: ['C'], 0xff54: ['B'], 0xff50: ['H'], 0xff57: ['F'],
  0xff63: [2, '~'], 0xffff: [3, '~'], 0xff55: [5, '~'], 0xff56: [6, '~'],
  0xffc2: [15, '~'], 0xffc3: [17, '~'], 0xffc4: [18, '~'], 0xffc5: [19, '~'], 0xffc6: [20, '~'], 0xffc7: [21, '~'], 0xffc8: [23, '~'], 0xffc9: [24, '~'],
};
const SS3_KEYS = { 0xffbe: 'P', 0xffbf: 'Q', 0xffc0: 'R', 0xffc1: 'S' };            // F1 bis F4
const APP_CURSOR = new Set([0xff51, 0xff52, 0xff53, 0xff54, 0xff50, 0xff57]);        // im Anwendungsmodus ESC O statt ESC [

/** Zeichen mit Strg/Alt: Strg+Buchstabe = Steuerzeichen, Alt = ESC davor (wie xterm). */
export function charBytes(ch, mods = {}) {
  const cp = ch.codePointAt(0);
  let out = ch;
  if (mods.ctrl) {
    if (cp >= 0x61 && cp <= 0x7a) out = String.fromCharCode(cp - 0x60);
    else if (cp >= 0x41 && cp <= 0x5a) out = String.fromCharCode(cp - 0x40);
    else if (cp === 0x20 || cp === 0x40) out = '\0';
    else if (cp >= 0x5b && cp <= 0x5f) out = String.fromCharCode(cp - 0x40);          // [ \ ] ^ _
    else if (cp === 0x3f) out = '\x7f';
    else if (cp === 0x2f) out = '\x1f';
  } else if (mods.shift && cp >= 0x61 && cp <= 0x7a) {
    out = ch.toUpperCase();                                                          // die Leiste sendet Kleinbuchstaben mit gehaltener Umschalttaste
  }
  return mods.alt ? '\x1b' + out : out;
}

/** Die Bytes (als Text) fuer eine Taste. mods = {ctrl, alt, shift}; null, wenn die Taste im Terminal nichts bedeutet. */
export function keysymBytes(sym, mods = {}, appCursor = false) {
  const m = 1 + (mods.shift ? 1 : 0) + (mods.alt ? 2 : 0) + (mods.ctrl ? 4 : 0);
  const csi = CSI_KEYS[sym];
  if (csi) {
    if (csi.length === 1) return m > 1 ? `\x1b[1;${m}${csi[0]}` : (appCursor && APP_CURSOR.has(sym) ? '\x1bO' : '\x1b[') + csi[0];
    return m > 1 ? `\x1b[${csi[0]};${m}~` : `\x1b[${csi[0]}~`;
  }
  const ss3 = SS3_KEYS[sym];
  if (ss3) return m > 1 ? `\x1b[1;${m}${ss3}` : '\x1bO' + ss3;
  let s;
  switch (sym) {
    case 0xff0d: s = '\r'; break;
    case 0xff08: s = mods.ctrl ? '\x08' : '\x7f'; break;
    case 0xff09: return mods.shift ? '\x1b[Z' : (mods.alt ? '\x1b\t' : '\t');
    case 0xff1b: s = '\x1b'; break;
    default: {
      const cp = sym < 0x100 ? sym : sym >= 0x01000000 && sym <= 0x0110ffff ? sym - 0x01000000 : null;
      if (cp === null || cp < 0x20 || cp === 0x7f) return null;
      return charBytes(String.fromCodePoint(cp), mods);
    }
  }
  return mods.alt ? '\x1b' + s : s;
}

/** What the field of a phone's keyboard changed, as bytes: the backspaces, then the new text; Ctrl, Alt and Shift of the key rows go to its first character. */
export function fieldBytes(back, add, held = {}) {
  const [first, ...rest] = [...add];
  const text = first && (held.ctrl || held.alt || held.shift) ? charBytes(first, held) + rest.join('') : add;
  return '\x7f'.repeat(back) + text;
}

/* ---------- Farben: dem App-Design folgen (m3.css, sonst die --md-Werte aus app.js) ---------- */
const ANSI_DARK = ['#2e3436', '#ef6b6b', '#8ae234', '#fce94f', '#729fcf', '#c58af9', '#34e2e2', '#d3d7cf', '#6e7679', '#ff8c8c', '#a6f562', '#fff06e', '#9bbfe6', '#d9a8ff', '#6af0f0', '#ffffff'];
const ANSI_LIGHT = ['#1f2328', '#c4271b', '#2a7a1e', '#8a6a00', '#1f5fbf', '#8a3fbf', '#0e7c86', '#6e7681', '#57606a', '#e5251f', '#1a7f37', '#9a6700', '#0969da', '#a371f7', '#1b7c83', '#32383f'];
let probeCtx = null;
/** Beliebige CSS-Farbe (auch oklch aus m3.css) in #rrggbb umrechnen; der Browser rechnet, xterm bekommt nur einfache Werte. */
function toHex(css, fallback) {
  try {
    probeCtx ??= Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
    probeCtx.clearRect(0, 0, 1, 1); probeCtx.fillStyle = '#000'; probeCtx.fillStyle = css; probeCtx.fillRect(0, 0, 1, 1);
    const d = probeCtx.getImageData(0, 0, 1, 1).data;
    return '#' + [d[0], d[1], d[2]].map((v) => v.toString(16).padStart(2, '0')).join('');
  } catch { return fallback; }
}
function cssColor(el, names, fallback) {
  const probe = document.createElement('i');
  Object.assign(probe.style, { position: 'absolute', width: '0', height: '0', visibility: 'hidden' });         // property by property: the policy of the page allows no cssText (SEC-02)
  el.appendChild(probe);
  try {
    for (const n of names) {
      probe.style.color = ''; probe.style.color = `var(${n})`;
      if (!getComputedStyle(document.documentElement).getPropertyValue(n).trim()) continue;
      return toHex(getComputedStyle(probe).color, fallback);
    }
  } finally { probe.remove(); }
  return fallback;
}
export function themeFor(host) {
  const dark = getComputedStyle(document.documentElement).colorScheme.includes('dark') || (!getComputedStyle(document.documentElement).colorScheme.includes('light') && matchMedia('(prefers-color-scheme: dark)').matches);
  const bg = cssColor(host, ['--screen-bg', '--surface'], dark ? '#14141a' : '#fbfbfd');
  const fg = cssColor(host, ['--screen-ink', '--text'], dark ? '#e6e6ec' : '#1b1b20');
  const sel = cssColor(host, ['--accent-soft'], dark ? '#3a3f6b' : '#cfd6ff');
  const cur = cssColor(host, ['--accent'], dark ? '#a8b4ff' : '#3f51b5');
  const a = dark ? ANSI_DARK : ANSI_LIGHT;
  return {
    dark, background: bg, foreground: fg, cursor: cur, cursorAccent: bg, selectionBackground: sel, selectionInactiveBackground: sel,
    black: a[0], red: a[1], green: a[2], yellow: a[3], blue: a[4], magenta: a[5], cyan: a[6], white: a[7],
    brightBlack: a[8], brightRed: a[9], brightGreen: a[10], brightYellow: a[11], brightBlue: a[12], brightMagenta: a[13], brightCyan: a[14], brightWhite: a[15],
  };
}

const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text) n.textContent = text; return n; };

/** Whether the drawing area of the WebGL renderer (pixels) is not what its size on the page and the pixel ratio say; one line of rounding is no difference, an area without a size is not judged. */
export function glMismatch(pixels, css, ratio) {
  return css > 0 && pixels > 0 && ratio > 0 && Math.abs(pixels - css * ratio) > Math.max(4, ratio * 2);
}

/**
 * Die Terminal-Ansicht (xterm.js plus Verbindung zum Server); die Sitzungsart fuer den Verwalter ist terminal-session.js.
 * opts.take: a ticket that takes a kept shell instead of starting one; .kept holds what the server says about keeping ({ token, keep, handle }), null when a shell ends with its browser.
 * opts: { conn: {id, name}, sid, password, container, onState(state, info), onTitle(text), onKeyUsed(), onAuthExpired(), onTap(), externalKeyboard }
 * sid: Sitzungskennung des Browsers (Slot auf dem Server, siehe docs/SESSIONS.md). externalKeyboard: a phone's keyboard types into an own field (term-kb.js),
 * the textarea of xterm shows no keyboard; it still takes a hardware keyboard while the field is closed.
 * Zustaende: 'connecting' | 'connected' | 'closed' ({message, code, fatal}) | 'error' ({message, fatal}); fatal = nicht wiederholen (Anmeldung abgelehnt, Schluessel abgelehnt).
 */
export class TerminalView {
  constructor(opts) {
    this.opts = opts;
    this.conn = opts.conn;
    this.password = opts.password || null;
    this.host = el('div', 'term-host');
    this.host.hidden = true;
    opts.container.appendChild(this.host);
    this.term = null; this.fit = null; this.ws = null;
    this.typer = null; this.secretTimer = 0;
    this.held = { ctrl: false, alt: false, shift: false };       // Umschalter der Sondertasten-Leiste
    this.state = 'idle'; this.connected = false; this.destroyed = false; this.active = true;
    this.pending = 0; this.paused = false; this.generation = 0;
    this.kept = null; this.take = opts.take || null; this.tmux = false; this.replaying = false;
    this.link = new LinkHealth(); this.linkTimer = 0; this.pingId = 0;        // Lebenszeichen der Leitung (link-health.js)
    this.lastClose = null;
    this.rtt = null; this.lastPingAt = 0; this.pingTimes = [];      // the round trip of the last ping (ms), for the info line
    this.fontSize = clamp(store.get('termFont', matchMedia('(pointer: coarse)').matches ? 13 : 14), 8, 30);
    this.lastCols = 0; this.lastRows = 0; this.resizeTimer = 0; this.fitFrame = 0;
    this.cwd = null; this.oscHost = '';                          // Ordner der Shell laut OSC 7 (null: unbekannt) und der Rechnername, den sie dabei nennt
  }

  get ready() { return this.connected; }

  /* ---------- Verbindung ---------- */
  async connect({ acceptHostKey } = {}) {
    if (this.destroyed) return;
    const gen = ++this.generation;
    this._closeSocket();
    this._setState('connecting', { message: t('term.connecting') });
    try { await this._ensureTerminal(); } catch (e) { console.error('Terminal konnte nicht gestartet werden', e); return this._setState('error', { message: t('term.loadFailed'), fatal: false }); }
    if (gen !== this.generation) return;
    this.host.hidden = false;
    this._fitNow();
    const cols = this.term.cols, rows = this.term.rows;
    // a kept shell is attached again by its token, or taken by the ticket of the list: no login, no new shell
    let query = this.kept ? 'resume=' + encodeURIComponent(this.kept.token) : this.take ? 'take=' + encodeURIComponent(this.take) : '';
    this.take = null;          // good for one try
    let ticket;
    if (!query) try {
      const resp = await fetch('/api/remote/ticket', {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Base': '1' }, signal: AbortSignal.timeout(10000),
        body: JSON.stringify({ ...(this.conn.quick ? { quick: this.conn.quick } : { connection: this.conn.id }), sid: this.opts.sid || undefined, tab: this.opts.tab || undefined, password: this.password || undefined, username: this.opts.username || undefined, cols, rows, acceptHostKey: acceptHostKey || undefined }),
      });
      const data = await resp.json().catch(() => ({}));
      if (gen !== this.generation) return;
      if (resp.status === 401) return this.opts.onAuthExpired?.();
      if (!resp.ok) return this._setState('error', { message: bodyMsg(data, resp.status) || t('term.errorStatus', { status: resp.status }), fatal: resp.status < 500 && resp.status !== 429 });      // a server that restarts is tried again
      ticket = data.ticket;
    } catch (e) {
      if (gen !== this.generation) return;
      return this._setState('error', { message: e.name === 'TimeoutError' || e.name === 'TypeError' ? t('term.noServerCheckNet') : e.message, fatal: false });
    }
    query ||= 'ticket=' + encodeURIComponent(ticket);
    const ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/api/remote/ssh?' + query);
    ws.binaryType = 'arraybuffer';
    this.ws = ws;
    let ended = false;
    this.link.reset(); clearInterval(this.linkTimer); this.rtt = null; this.pingTimes = [];
    this.linkTimer = setInterval(() => this._linkTick(), 1000);
    ws.onmessage = (ev) => { if (gen === this.generation) this._onMessage(new Uint8Array(ev.data), (e) => { ended = e; }); };
    ws.onclose = (ev) => {
      if (gen !== this.generation || this.destroyed) return;
      this.connected = false; clearInterval(this.linkTimer);
      this.lastClose = { code: ev.code, clean: ev.wasClean, at: Date.now(), reason: ev.wasClean ? 'closed' : 'dropped' };
      if (ended) return;                                               // der Server hat schon gesagt, warum
      this._setState(this.everConnected ? 'closed' : 'error', { message: this.everConnected ? t('term.closedShellEnded') : t('term.noServer'), fatal: false });
    };
    ws.onerror = () => { /* onclose folgt */ };
  }

  _linkTick() {
    const a = this.link.tick();
    if (a === 'ping') this._ping(); else if (a === 'dead') this._lineDead('silence');
    else if (this.link.enabled && this.connected && performance.now() - this.lastPingAt >= 4000) this._ping();       // a measuring ping for the info line (the answer's time is `rtt`)
  }

  _ping() { this.lastPingAt = performance.now(); this.pingTimes.push(this.lastPingAt); if (this.pingTimes.length > 8) this.pingTimes.shift(); const id = ++this.pingId >>> 0; this._sendRaw(TO.ping, new Uint8Array([id >>> 24, (id >>> 16) & 255, (id >>> 8) & 255, id & 255])); }

  /** Kein Lebenszeichen mehr: die Leitung aktiv schliessen und wie einen Abriss melden (ohne Code: bei tmux haengt sich die Sitzung wieder an). */
  _lineDead(reason) {
    this.lastClose = { code: 0, clean: false, at: Date.now(), reason };
    const gen = this.generation;
    this._closeSocket();
    if (this.destroyed || gen !== this.generation) return;
    this._setState(this.everConnected ? 'closed' : 'error', { message: this.everConnected ? t('term.closedShellEnded') : t('term.noServer'), fatal: false });
  }

  /** Seite wieder sichtbar nach awayMs: 'ping' (Probe laeuft), 'reconnect' (Server ohne Lebenszeichen) oder null. */
  probe(awayMs) {
    if (!this.connected) return null;
    const a = this.link.visible(awayMs);
    if (a === 'ping') { this._ping(); setTimeout(() => { if (this.ws) this._linkTick(); }, PROBE_MS + 60); }
    return a;
  }

  /** The page gives the line up (it was away too long, or a try hangs): reported like a dropped line. */
  drop(reason) { this.generation++; this._lineDead(reason); }

  _onMessage(m, markEnded) {
    this.link.touchRx();
    switch (m[0]) {
      case FROM.pong: { const at = this.pingTimes.shift(); if (at !== undefined) this.rtt = Math.round(performance.now() - at); break; }
      case FROM_FILE: { let info = null; try { info = JSON.parse(new TextDecoder().decode(m.subarray(1))); } catch { /* broken: nothing */ } if (info) this.opts.onFileResult?.(info); break; }
      case FROM.data: {
        const chunk = m.subarray(1);
        this.pending += chunk.length;
        this.term.write(chunk, () => {
          this.pending -= chunk.length;
          if (this.paused && this.pending < LOW_WATER) { this.paused = false; this._sendRaw(TO.resume); }
          this.opts.onOutput?.();
          this._watchSecret();
        });
        if (!this.paused && this.pending > HIGH_WATER) { this.paused = true; this._sendRaw(TO.pause); }
        break;
      }
      case FROM.session: {
        const info = JSON.parse(new TextDecoder().decode(m.subarray(1)));
        this.kept = info.keep > 0 ? { token: String(info.token), keep: info.keep, handle: String(info.handle) } : null;
        break;
      }
      case FROM.replay: {
        // what the shell wrote before: drawn once; a question inside it (where is the cursor, what are you) is not answered again, and nothing it copied is copied again
        this.replaying = true;
        this.term.write(m.subarray(1), () => { this.replaying = false; this.opts.onOutput?.(); this._watchSecret(); });
        break;
      }
      case FROM.ready: {
        const info = JSON.parse(new TextDecoder().decode(m.subarray(1)));
        this.tmux = info.keep === 'tmux';
        if (this.everConnected) { this.term.reset(); this.sgrMouse = false; }        // the same view attached again: the kept output, or tmux, draws the screen anew
        this.typer?.forget();
        this.connected = true; this.everConnected = true; this.fingerprint = info.fingerprint;
        if (info.link) this.link.enable();
        if (document.hidden) this._sendRaw(TO.background, new Uint8Array([1]));          // a connection that opens while the page is hidden
        if (info.hostKey === 'new') this._banner(t('term.hostKeyNew', { fingerprint: info.fingerprint }));
        else if (info.hostKey === 'changed-accepted') this._banner(t('term.hostKeyAccepted', { fingerprint: info.fingerprint }));
        // Programm-Sitzung: was der Server gefunden hat (fehlendes Programm, Verzeichnis oder tmux) nie still lassen: als Hinweis und als Zeile im Terminal
        const notices = noticeTexts(info.notice, this.conn, t);
        if (notices.length) {
          this.term.write(notices.map((n) => `\r\n\x1b[33m[Remote] ${n}\x1b[0m`).join('') + '\r\n');
          this._banner(notices.join(' '), 15000);
        }
        this.lastCols = 0;                                              // die Groesse nach dem Verbinden einmal sicher melden
        this._setState('connected', { hostKey: info.hostKey, fingerprint: info.fingerprint, program: info.program, keep: info.keep, notices });
        this._sendResize(true);
        if (this.active && !this._panelHeld()) this.focus();
        break;
      }
      case FROM.end: {
        markEnded(true);
        const info = JSON.parse(new TextDecoder().decode(m.subarray(1)));
        this.connected = false;
        this.kept = null;          // ended, taken elsewhere or gone: there is nothing to attach to
        if (info.code === END_HOSTKEY) return this._hostKeyDialog(info);
        if (info.code === END_SESSION_EXPIRED) return this.opts.onAuthExpired?.();
        const wasUp = this.everConnected;
        this._setState(wasUp ? 'closed' : 'error', { message: serverMsg(info.message), code: info.code, fatal: !wasUp && (info.code === 769) });
        break;
      }
    }
  }

  _closeSocket() {
    const ws = this.ws; this.ws = null; clearInterval(this.linkTimer);
    if (ws) { ws.onmessage = ws.onclose = ws.onerror = null; try { ws.close(); } catch { /* egal */ } }
    this.connected = false; this.pending = 0; this.paused = false;
  }

  disconnect() { this.generation++; this._closeSocket(); }

  /** Whether leaving the page ends this shell: connected, not kept by the server and not in tmux. */
  get endsWithPage() { return this.connected && !this.kept && !this.tmux; }

  /** The person ends the shell (close, disconnect, sign off): the server is told, so it is not kept. */
  finish() {
    if (this.ws?.readyState === WebSocket.OPEN) this._sendRaw(TO.end);
    else if (this.kept) fetch('/api/remote/kept/end', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Base': '1' }, body: JSON.stringify({ id: this.kept.handle }), keepalive: true }).catch(() => {});
    this.kept = null;
    this.disconnect();
  }

  destroy() {
    this.destroyed = true; this.generation++;
    this._closeSocket();
    clearTimeout(this.secretTimer); clearTimeout(this.resizeTimer); clearTimeout(this.fitFrame); cancelAnimationFrame(this.flingFrame);
    this.resizeObserver?.disconnect(); this.themeObserver?.disconnect();
    this.mql?.removeEventListener('change', this.onScheme);
    this.under?.dispose();
    if (this.onVisibility) document.removeEventListener('visibilitychange', this.onVisibility);
    try { this.term?.dispose(); } catch { /* egal */ }
    this.host.remove();
  }

  _setState(state, info = {}) {
    this.state = state;
    this.opts.onState?.(state, info);
  }

  /* ---------- Senden ---------- */
  _sendRaw(kind, payload) {
    const ws = this.ws;
    if (!ws || ws.readyState !== WebSocket.OPEN) return false;
    const m = new Uint8Array(1 + (payload ? payload.length : 0));
    m[0] = kind;
    if (payload) m.set(payload, 1);
    this.link.touchTx();
    ws.send(m);
    return true;
  }
  /** A message of the file upload (6 to 9 of SshProtocol): the kind, then the id (u32) when there is one, then the bytes. */
  sendFileMessage(kind, payload, id) {
    if (id === undefined) return this._sendRaw(kind, payload);
    const m = new Uint8Array(4 + (payload ? payload.length : 0)); new DataView(m.buffer).setUint32(0, id); if (payload) m.set(payload, 4);
    return this._sendRaw(kind, m);
  }
  /** Text an die Shell (UTF-8), in Stuecken; bei sehr langem Text nicht den ganzen WebSocket-Puffer fuellen. */
  _sendText(text) {
    if (!this.connected || !text) return;
    if (/[\r\n]/.test(text)) this.opts.onEnter?.();
    const bytes = enc.encode(text);
    for (let i = 0; i < bytes.length; i += MAX_FRAME) {
      let end = Math.min(bytes.length, i + MAX_FRAME);
      while (end < bytes.length && (bytes[end] & 0xc0) === 0x80) end--;       // nicht mitten in einem UTF-8-Zeichen trennen
      this._sendRaw(TO.data, bytes.subarray(i, end));
      i = end - MAX_FRAME;
    }
  }
  _sendResize(force = false) {
    if (!this.connected || !this.term) return;
    const { cols, rows } = this.term;
    if (!force && cols === this.lastCols && rows === this.lastRows) return;
    this.lastCols = cols; this.lastRows = rows;
    this._sendRaw(TO.resize, new Uint8Array([cols >> 8, cols & 255, rows >> 8, rows & 255]));
  }

  /** Text an das Programm (Schnelltasten und Eingabeleiste); gesendet wird nur bei stehender Verbindung. */
  sendText(text) { this.typer?.forget(); this._sendText(text); this.opts.onKeyUsed?.(); }
  /** Kurzer Hinweis oben im Terminal. */
  notify(text, ms = 5000) { this._banner(text, ms); }

  /** Eingaben der Sondertasten-Leiste: X11-Keysym, wie beim Stream-Client. */
  sendKeyEvent(pressed, sym) {
    const mod = MODKEY[sym];
    if (mod) { if (mod !== 'meta') this.held[mod] = !!pressed; return; }
    if (!pressed) return;
    const bytes = keysymBytes(sym, this.held, !!this.term?.modes.applicationCursorKeysMode);
    if (bytes) { this.typer?.forget(); this._sendText(bytes); this.opts.onKeyUsed?.(); }
  }
  /** Text wie getippt (Strg/Alt der Leiste gelten fuer ein einzelnes Zeichen). */
  _typed(data) {
    if (this.replaying) return;                                          // an answer of xterm to a question in the kept output
    if ([...data].length !== 1) { this._sendText(data); return; }       // also the answers of the terminal to the program: they release nothing
    this.typer?.forget();
    this._sendText(charBytes(data, this.held)); this.opts.onKeyUsed?.();
  }
  _anyHeld() { return this.held.ctrl || this.held.alt || this.held.shift; }
  /** A named key or a combination of a keyboard, with what the key rows hold. */
  _pressed(sym, mods) {
    const all = { ctrl: !!mods.ctrl || this.held.ctrl, alt: !!mods.alt || this.held.alt, shift: !!mods.shift || this.held.shift };
    const bytes = keysymBytes(sym, all, !!this.term?.modes.applicationCursorKeysMode);
    if (bytes) { this._sendText(bytes); this.opts.onKeyUsed?.(); }
  }

  /* ---------- the keyboard of a phone (term-kb.js) ---------- */
  _makeKeyboard() {
    const field = el('input', 'term-kb');
    for (const [k, v] of Object.entries({ autocomplete: 'off', autocapitalize: 'none', autocorrect: 'off', spellcheck: 'false', enterkeyhint: 'enter', 'data-lpignore': 'true', 'data-form-type': 'other', 'aria-label': t('term.kbField') })) field.setAttribute(k, v);
    this.typer = createTermKeyboard(field, {
      ready: () => this.connected,
      typed: (back, add) => {
        const changed = !!add && this._anyHeld();
        this._sendText(fieldBytes(back, add, this.held));
        if (add) this.opts.onKeyUsed?.();
        return changed;
      },
      key: (sym, mods) => this._pressed(sym, mods),
      char: (ch, mods) => { this._sendText(charBytes(ch, { ctrl: mods.ctrl || this.held.ctrl, alt: mods.alt || this.held.alt, shift: mods.shift || this.held.shift })); this.opts.onKeyUsed?.(); },
      shortcut: (e) => this._keyHandler(e, true),
    }, { type: inputTypeOf(loadInputMode(localStorage)) });
    this.host.appendChild(field);
  }
  /** While the field is in use, a password question of the shell turns it into a password field. */
  _watchSecret() {
    if (!this.typer || this.secretTimer) return;
    this.secretTimer = setTimeout(() => { this.secretTimer = 0; if (!this.destroyed) this.typer.secret(this.asksPassword()); }, 150);
  }

  /* ---------- Terminal ---------- */
  async _ensureTerminal() {
    if (this.term) return;
    const { Terminal, FitAddon, WebglAddon, Unicode11Addon } = await loadLib();
    if (this.destroyed || this.term) return;
    const theme = themeFor(this.host);
    this.dark = theme.dark;
    const term = new Terminal({
      fontFamily: FONT, fontSize: this.fontSize, lineHeight: 1.12, cursorBlink: true, cursorStyle: 'block', scrollback: 10000,
      allowProposedApi: true, macOptionIsMeta: true, theme, minimumContrastRatio: 3, drawBoldTextInBrightColors: false,
      rightClickSelectsWord: false, fastScrollModifier: 'shift',
    });
    this.term = term;
    this.fit = new FitAddon();
    term.loadAddon(this.fit);
    term.loadAddon(new Unicode11Addon());
    term.unicode.activeVersion = '11';
    this.host.hidden = false;                                       // xterm misst beim Oeffnen: ein verstecktes Element hat keine Groesse
    term.open(this.host);
    if (store.get('termGl', true)) {
      try {
        const gl = new WebglAddon();
        const drop = () => { try { gl.dispose(); } catch { /* egal */ } };       // der normale Renderer uebernimmt
        gl.onContextLoss(drop);
        const before = new Set(this.host.querySelectorAll('canvas'));
        term.loadAddon(gl);
        // Der Renderer rechnet mit devicePixelRatio, seine Flaeche bekommt aber die Groesse, die der Browser misst. Passen beide nicht zusammen, malt er neben die Flaeche: das Terminal bleibt schwarz.
        // Die Flaeche aendert sich beim Einpassen, beim Drehen und wenn der Browser neu misst: geprueft wird nach jeder Aenderung, die er meldet.
        const areas = [...this.host.querySelectorAll('canvas')].filter((c) => !before.has(c) && !c.classList.contains('xterm-link-layer'));
        const watch = new ResizeObserver(() => setTimeout(() => {
          if (this.term !== term) { watch.disconnect(); return; }
          if (areas.some((c) => c.isConnected && glMismatch(c.width, c.clientWidth, devicePixelRatio))) { watch.disconnect(); drop(); }
        }, 120));
        for (const c of areas) { try { watch.observe(c, { box: 'device-pixel-content-box' }); } catch { watch.observe(c); } }
      } catch { /* kein WebGL: der normale Renderer zeichnet */ }
    }
    this.host.style.background = theme.background;
    // Mit der Bildschirmtastatur der Seite soll ein Tippen ins Terminal nicht die Tastatur von xterm oeffnen
    if (this.opts.externalKeyboard) { term.textarea?.setAttribute('inputmode', 'none'); this._makeKeyboard(); }
    term.onData((d) => this._typed(d));
    term.onBinary((d) => { if (this.connected && !this.replaying) this._sendRaw(TO.data, Uint8Array.from(d, (c) => c.charCodeAt(0))); });
    term.onBell(() => { if (!this.replaying) this._bell(); });
    term.onTitleChange((t) => this.opts.onTitle?.(t));
    term.attachCustomKeyEventHandler((e) => this._keyHandler(e));
    // Hat das Programm die SGR-Mauskodierung (1006) eingeschaltet? Davon haengt ab, wie das Wischen als Mausrad gemeldet wird
    term.parser.registerCsiHandler({ prefix: '?', final: 'h' }, (p) => { if (p.includes(1006)) this.sgrMouse = true; return false; });
    term.parser.registerCsiHandler({ prefix: '?', final: 'l' }, (p) => { if (p.includes(1006)) this.sgrMouse = false; return false; });
    // OSC 7: die Shell meldet ihren Ordner (fuer Dateien und Bilder, die ins Terminal kommen). Nur ein absoluter Pfad auf diesem Rechner zaehlt; ein anderer Rechnername
    // (ein ssh im Terminal) heisst: dessen Ordner gibt es hier nicht, also unbekannt.
    term.parser.registerOscHandler(7, (data) => {
      const r = parseOsc7(data);
      if (!r) return true;
      if (!this.oscHost && r.host) this.oscHost = r.host;
      this.cwd = sameHost(r.host, this.oscHost, this.conn.host) ? r.path : null;
      return true;
    });
    // OSC 52: ein Programm (tmux mit set-clipboard, vim, ...) setzt die Zwischenablage. Nur Schreiben, nie Lesen (die Abfrage "?" bleibt unbeantwortet), hoechstens 100 KB.
    term.parser.registerOscHandler(52, (data) => { const r = parseOsc52(data); if (r && !this.replaying) this.copyText(r.text); return true; });
    this.resizeObserver = new ResizeObserver(() => this._scheduleFit());
    this.resizeObserver.observe(this.host);
    // Design: folgt App-Farben (Stil der Wurzel aendert sich) und dem System (hell/dunkel)
    this.onScheme = () => this._applyTheme();
    this.mql = matchMedia('(prefers-color-scheme: dark)');
    this.mql.addEventListener('change', this.onScheme);
    this.onVisibility = () => { if (this.connected) this._sendRaw(TO.background, new Uint8Array([document.hidden ? 1 : 0])); };
    document.addEventListener('visibilitychange', this.onVisibility);
    this.themeObserver = new MutationObserver(() => this._applyTheme());
    this.themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['style', 'class', 'data-theme'] });
    this._setupSelection();
    this._wireFiles();
  }

  _applyTheme() {
    if (!this.term) return;
    const t = themeFor(this.host);
    const sig = JSON.stringify(t);
    if (sig === this.themeSig) return;
    this.themeSig = sig;
    this.term.options.theme = t;
    this.host.style.background = t.background;
  }

  _fitNow() {
    if (!this.term || !this.active || this.host.hidden || !this.host.clientWidth || !this.host.clientHeight) return;
    const dims = this.fit.proposeDimensions();
    if (!dims || !Number.isFinite(dims.cols) || !Number.isFinite(dims.rows)) return;
    const cols = Math.max(2, dims.cols), rows = Math.max(1, dims.rows);
    if (cols !== this.term.cols || rows !== this.term.rows) this.term.resize(cols, rows);
  }
  /** Groesse folgt dem Behaelter: zuerst lokal (billig), die Meldung an den Server gesammelt (Tastatur-Animationen melden viele Zwischengroessen). */
  _scheduleFit() {
    if (this.held || this.fitFrame) return;
    // Zeitgeber statt requestAnimationFrame: der laeuft in Hintergrund-Tabs gar nicht, und die Groesse soll trotzdem stimmen, wenn der Tab zurueckkommt
    this.fitFrame = setTimeout(() => {
      this.fitFrame = 0;
      this._fitNow();
      clearTimeout(this.resizeTimer);
      this.resizeTimer = setTimeout(() => this._sendResize(), 180);
    }, 30);
  }
  fitSoon() { this._scheduleFit(); }
  /** While an edge of the desk's window is dragged the terminal keeps its size; it is fitted once when the edge is let go. */
  hold(on) { this.held = !!on; if (!on) this._scheduleFit(); }

  /** Ansicht im Hintergrund (versteckt): nicht anpassen, die Verbindung bleibt. */
  setActive(active) { this.setShown(active); if (active) this.focus(); }
  /** Sichtbar oder versteckt, ohne den Fokus zu nehmen (Tabs und Bereiche: nur der aktive bekommt den Fokus) */
  setShown(on) {
    this.active = !!on;
    this.host.style.visibility = on ? '' : 'hidden';
    if (on) this._scheduleFit();
  }

  /** What happens by itself: the keyboard goes to the terminal. A phone's keyboard stays as it is: it is not opened, and an open one moves to the field of this terminal. */
  focus() {
    if (!this.typer) return this.focusInput();
    const at = document.activeElement;
    if (!at?.classList.contains('term-kb')) { try { this.term?.focus(); } catch { /* egal */ } }
    else if (at !== this.typer.field) this.typer.field.focus({ preventScroll: true });
  }
  /** A field of the side panel has the keyboard: what happens by itself does not take it (side-panel.js). */
  _panelHeld() { return !!document.activeElement?.closest?.('.rs-panel'); }
  /** The person asks for the keyboard (a tap, the keyboard key): the field of the phone, else xterm's textarea. */
  focusInput() {
    const field = this.typer?.field;
    if (field) { if (document.activeElement === field) field.blur(); field.focus({ preventScroll: true }); return; }      // blur first: a keyboard the person closed comes back
    try { this.term?.focus(); } catch { /* egal */ }
  }
  blur() { this.typer?.field.blur(); try { this.term?.blur(); } catch { /* egal */ } }
  get keyboardFocused() { return !!this.term && this.host.contains(document.activeElement); }

  /** Schriftgroesse (Zoom der Leiste, Zwei-Finger-Geste): Schritte in Punkten. */
  zoom(delta) { this.setFontSize(this.fontSize + delta); }
  resetFont() { this.setFontSize(DEFAULT_FONT); }
  setFontSize(px) {
    px = clamp(Math.round(px), 8, 30);
    if (px === this.fontSize || !this.term) return;
    this.fontSize = px; store.set('termFont', px);
    this.term.options.fontSize = px;
    // die neue Zeichengroesse steht erst nach dem naechsten Zeichnen fest: danach noch einmal anpassen
    this._scheduleFit();
    setTimeout(() => this._scheduleFit(), 120);
    this._banner(px + ' pt', 900);
  }

  _bell() {
    this.host.classList.add('bell');
    setTimeout(() => this.host.classList.remove('bell'), 140);
    try { navigator.vibrate?.(18); } catch { /* egal */ }
  }

  _banner(text, ms = 7000) {
    if (this.opts.onNote) { this.opts.onNote(text, ms); return; }       // the page has a message line in its top band: nothing lies over the terminal
    this.bannerEl?.remove();
    const b = el('div', 'term-banner', text);
    this.host.appendChild(b);
    this.bannerEl = b;
    setTimeout(() => { if (this.bannerEl === b) { b.remove(); this.bannerEl = null; } }, ms);
  }

  /* ---------- Kopieren und Einfuegen ---------- */
  getSelection() { return this.term ? this.term.getSelection() : ''; }
  /** The text of the cursor's line up to the cursor, for a look at whether it asks for a password (vault). Handed to a check and dropped: never kept, never logged. */
  cursorLine() {
    const t = this.term;
    if (!t) return '';
    const b = t.buffer.active;
    const line = b.getLine(b.baseY + b.cursorY);
    return line ? line.translateToString(true, 0, b.cursorX) : '';
  }

  /** Whether the line the cursor is on asks for a password (vault-phone-logic.js); only yes or no leaves this. */
  asksPassword() {
    const t = this.term;
    if (!t) return false;
    const b = t.buffer.active;
    let textBelow = false;
    for (let y = b.baseY + b.cursorY + 1; y < b.baseY + t.rows - 1 && !textBelow; y++) textBelow = !!b.getLine(y)?.translateToString(true).trim();
    return asksPassword({ line: this.cursorLine(), alternate: b.type === 'alternate', textBelow });
  }

  async copy() { return this.copyText(this.getSelection()); }
  async copyText(text) {
    if (!text) return false;
    this.opts.onCopied?.(text);
    try { await navigator.clipboard.writeText(text); }
    catch {
      // Ohne Zwischenablage-Zugriff (kein HTTPS, Berechtigung): der alte Weg ueber ein verstecktes Textfeld
      const ta = Object.assign(document.createElement('textarea'), { value: text });
      Object.assign(ta.style, { position: 'fixed', opacity: '0', left: '-1000px' });
      document.body.appendChild(ta); ta.select();
      let ok = false; try { ok = document.execCommand('copy'); } catch { /* egal */ }
      ta.remove(); this.focus();
      if (!ok) { this._banner(t('term.copyFailed')); return false; }
    }
    this._banner(t('term.copied'), 900);
    return true;
  }
  paste(text) { if (!text) return; this.typer?.forget(); this.term?.paste(text); }

  /* ---------- Dateien und Bilder: einfuegen, ablegen, "Datei einfuegen" im Menue (der Upload steht in term-upload.js, die Sitzung ruft ihn) ---------- */
  /** Dateien aus der Zwischenablage oder vom Ablegen: die Sitzung laedt sie hoch und gibt die Pfade zurueck; hier werden sie getippt (ohne Enter). */
  async _files(files) {
    if (!files.length || !this.opts.onFiles || this.filesBusy) return;
    if (!this.cwd && !store.get('osc7Hint', false)) { store.set('osc7Hint', true); this._banner(t('clip2.osc7Hint'), 15000); }
    this.filesBusy = true;
    try {
      const paths = await this.opts.onFiles(files, { dir: this.cwd || '' });
      const line = paths && quotePaths(paths);
      if (line) this.paste(line);
    } finally { this.filesBusy = false; if (!this._panelHeld()) this.focus(); }
  }
  _wireFiles() {
    const host = this.host;
    // Capture: vor xterm, das den Text selbst einfuegt. Text bleibt Text (chooseClipboard).
    host.addEventListener('paste', (e) => {
      const cd = e.clipboardData;
      if (!cd) return;
      const files = [...(cd.files || [])].map((f) => Object.assign(f, { fromClipboard: true }));
      const text = cd.getData('text/plain');
      if (chooseClipboard({ files, text }) !== 'files') {
        // Mehrere Zeilen: erst fragen (jede Zeile liefe sofort als Befehl). Eine Zeile geht wie bisher durch xterm (Klammer-Modus bleibt).
        if (text && !files.length) this.opts.onPasted?.(text);
        const own = !!this.typer && e.target === this.typer.field;        // our field: the paste goes through the terminal, never through the comparison
        if (text && !files.length && (own || pasteNeedsConfirm(text))) { e.preventDefault(); e.stopPropagation(); if (pasteNeedsConfirm(text)) this._confirmPaste(text); else this.paste(text); }
        return;
      }
      e.preventDefault(); e.stopPropagation();
      this._files(files);
    }, true);
    const hasFiles = (e) => e.dataTransfer && [...(e.dataTransfer.types || [])].includes('Files');
    host.addEventListener('dragover', (e) => { if (hasFiles(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
    host.addEventListener('drop', (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault(); e.stopPropagation();
      const items = [...(e.dataTransfer.items || [])];
      // Ordner werden nicht hochgeladen (der Upload kennt nur Dateien)
      const files = [...e.dataTransfer.files].filter((f, i) => !(items[i] && items[i].webkitGetAsEntry && items[i].webkitGetAsEntry()?.isDirectory));
      if (files.length < e.dataTransfer.files.length) this._banner(t('clip2.noFolders'), 4000);
      this._files(files);
    });
  }
  pickFiles() {
    const input = Object.assign(document.createElement('input'), { type: 'file', multiple: true });
    Object.assign(input.style, { position: 'fixed', left: '-1000px', opacity: '0' });
    document.body.appendChild(input);
    input.addEventListener('change', () => { const files = [...input.files]; input.remove(); this._files(files); });
    input.addEventListener('cancel', () => input.remove());
    input.click();
  }
  /** The one paste: the device's clipboard; where it cannot be read or is empty the page may give its own (opts.onNoClipboard resolves true then). */
  async pasteFromClipboard() {
    let text = '', denied = false;
    try { text = await navigator.clipboard.readText(); } catch { denied = true; }
    if (text) { this.opts.onPasted?.(text); if (pasteNeedsConfirm(text)) this._confirmPaste(text); else this.paste(text); }
    else if (!(await this.opts.onNoClipboard?.()) && denied) this._banner(t('term.pasteDenied'), 6000);
    if (!this._panelHeld()) this.focus();
  }

  /** Tasten wie im Windows Terminal (term-keys.js entscheidet, hier steht, was sie tun). Was Tabs und Bereiche betrifft, geht an das Fenster (opts.onCommand). */
  /** Einfuegen von mehreren Zeilen: die ersten Zeilen zeigen, dann einfuegen oder abbrechen ("nicht mehr fragen" gilt fuer dieses Geraet) */
  _confirmPaste(text) {
    if (store.get('termPasteAsk', true) === false) { this.paste(text); return; }
    this._closeDialog();
    const lines = text.replace(/\r\n?/g, '\n').replace(/\n+$/, '').split('\n');
    const wrap = el('div', 'term-dialog');
    const box = el('div', 'box'); box.setAttribute('role', 'alertdialog');
    box.append(el('h2', '', t('term.pasteTitle', { n: lines.length })));
    const pre = el('pre', 'term-paste-preview'); pre.textContent = lines.slice(0, 6).join('\n') + (lines.length > 6 ? '\n…' : '');
    box.append(pre);
    const tick = el('label', 'hint'); const cb = document.createElement('input'); cb.type = 'checkbox'; tick.append(cb, document.createTextNode(' ' + t('term.pasteNoAsk')));
    const row = el('div', 'actions');
    const cancel = el('button', '', t('common.cancel')); cancel.type = 'button';
    const ok = el('button', 'primary', t('term.paste')); ok.type = 'button';
    const done = (doIt) => { if (cb.checked && doIt) store.set('termPasteAsk', false); this._closeDialog(); if (doIt) this.paste(text); this.focus(); };
    cancel.addEventListener('click', () => done(false)); ok.addEventListener('click', () => done(true));
    wrap.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); done(false); } });
    row.append(cancel, ok); box.append(tick, row); wrap.append(box);
    this.host.appendChild(wrap); this.dialogEl = wrap; ok.focus();
  }
  _closeDialog() { this.dialogEl?.remove(); this.dialogEl = null; }

  /* ---------- Suchen im Verlauf (Strg+Umschalt+F) ---------- */
  openSearch() {
    if (this.searchEl) { this.searchEl.querySelector('input').focus(); this.searchEl.querySelector('input').select(); return; }
    const bar = el('div', 'term-search'); bar.setAttribute('role', 'search');
    const input = el('input'); input.type = 'search'; input.placeholder = t('term.search'); input.setAttribute('aria-label', t('term.search'));
    const mk = (label, aria, fn) => { const b = el('button', '', label); b.type = 'button'; b.title = aria; b.setAttribute('aria-label', aria); b.addEventListener('mousedown', (e) => e.preventDefault()); b.addEventListener('click', fn); return b; };
    const status = el('span', 'term-search-n');
    this.searchFrom = { row: this.term.buffer.active.viewportY + this.term.rows - 1, col: 0 };
    const go = (back) => {
      const buf = this.term.buffer.active, lines = [];
      for (let i = 0; i < buf.length; i++) lines.push(buf.getLine(i)?.translateToString(false) || '');
      const hit = findInLines(lines, input.value, this.searchFrom, back);
      status.textContent = input.value ? (hit ? '' : t('term.searchNone')) : '';
      if (!hit) return;
      this.term.select(hit.col, hit.row, hit.length);
      this.term.scrollToLine(Math.max(0, hit.row - Math.floor(this.term.rows / 2)));
      this.searchFrom = back ? { row: hit.row, col: hit.col } : { row: hit.row, col: hit.col + 1 };
    };
    input.addEventListener('input', () => { this.searchFrom = { row: 0, col: 0 }; go(false); });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); go(e.shiftKey); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.closeSearch(); }
      e.stopPropagation();
    });
    bar.append(input, status, mk('↑', t('term.searchPrev'), () => go(true)), mk('↓', t('term.searchNext'), () => go(false)), mk('×', t('common.close'), () => this.closeSearch()));
    this.host.appendChild(bar); this.searchEl = bar; input.focus();
  }
  closeSearch() { this.searchEl?.remove(); this.searchEl = null; this.term?.clearSelection(); this.focus(); }

  _keyHandler(e, fromField = false) {
    // the menu key and Shift+F10 open the menu (docs/DECISIONS.md 43); the browser's own menu for that press stays away
    if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey && !e.ctrlKey && !e.altKey)) { e.preventDefault(); if (e.type === 'keydown') this.under.atCursor(); return false; }
    if (e.type !== 'keydown') return true;
    const cmd = termKey(e, { hasSelection: !!this.term && this.term.hasSelection() });
    if (!cmd) {
      // a named key of a keyboard while the key rows hold Ctrl, Alt or Shift: sent with them, and they are released
      if (fromField || !this._anyHeld() || !KEYS[e.key]) return true;
      e.preventDefault(); this.typer?.forget(); this._pressed(KEYS[e.key], { ctrl: e.ctrlKey, alt: e.altKey, shift: e.shiftKey }); return false;
    }
    switch (cmd.a) {
      case 'copy': this.copy().then(() => { if (cmd.thenClear) this.term.clearSelection(); }); break;
      case 'paste': return false;                         // das Einfuegen kommt als paste-Ereignis des Browsers (_wireFiles prueft es, bei mehreren Zeilen mit Rueckfrage)
      case 'search': this.openSearch(); break;
      case 'zoom': if (cmd.delta) this.zoom(cmd.delta); else this.setFontSize(DEFAULT_FONT); break;
      default: if (!this.opts.onCommand?.(cmd)) return true;
    }
    e.preventDefault();
    return false;
  }

  /* ---------- Auswahl per Finger und Rechtsklick-Menue ---------- */
  _cellAt(x, y) {
    const screen = this.host.querySelector('.xterm-screen');
    const r = screen.getBoundingClientRect();
    const cw = r.width / this.term.cols, ch = r.height / this.term.rows;
    const col = clamp(Math.floor((x - r.left) / cw), 0, this.term.cols - 1), vrow = clamp(Math.floor((y - r.top) / ch), 0, this.term.rows - 1);
    return { col, row: this.term.buffer.active.viewportY + vrow, cw, ch };
  }
  _wordAt(col, row) {
    const line = this.term.buffer.active.getLine(row);
    const text = line ? line.translateToString(false) : '';
    const sep = ' \t()[]{}\'"<>`,;|';
    if (!text || sep.includes(text[col] ?? ' ')) return { start: col, length: 1 };
    let a = col, b = col;
    while (a > 0 && !sep.includes(text[a - 1])) a--;
    while (b < text.length - 1 && !sep.includes(text[b + 1])) b++;
    return { start: a, length: b - a + 1 };
  }
  _selectRange(a, b) {                                   // a, b = {col, row}, in beliebiger Reihenfolge
    const [s, e] = (a.row < b.row || (a.row === b.row && a.col <= b.col)) ? [a, b] : [b, a];
    this.term.select(s.col, s.row, (e.row - s.row) * this.term.cols + (e.col - s.col) + 1);
  }

  /**
   * Wischen = scrollen. Im normalen Puffer der Scrollback; in der Alternativ-Ansicht (vim, less) Pfeiltasten wie beim Mausrad im Terminal;
   * meldet das Programm die Maus (tmux, htop), geht es als Mausrad-Ereignis hin (SGR-Kodierung, wenn das Programm sie eingeschaltet hat).
   * Synthetische wheel-Ereignisse nimmt xterm.js nicht an, darum wird hier selbst gerechnet.
   */
  _scrollBy(dy, x, y) {
    const t = this.term;
    const cell = this._cellAt(x, y);
    this.scrollAcc = (this.scrollAcc || 0) + dy / cell.ch;
    const n = Math.trunc(this.scrollAcc);
    if (!n) return;
    this.scrollAcc -= n;
    if (t.modes.mouseTrackingMode !== 'none') {
      const up = n < 0, col = cell.col + 1, row = clamp(Math.floor((y - this.host.querySelector('.xterm-screen').getBoundingClientRect().top) / cell.ch) + 1, 1, t.rows);
      for (let i = 0; i < Math.min(Math.abs(n), 8); i++) {
        this._sendText(this.sgrMouse ? `\x1b[<${up ? 64 : 65};${col};${row}M` : `\x1b[M${String.fromCharCode(32 + (up ? 64 : 65), 32 + col, 32 + row)}`);
      }
    } else if (t.buffer.active.type === 'alternate') {
      const key = (n < 0 ? 'A' : 'B'), seq = (t.modes.applicationCursorKeysMode ? '\x1bO' : '\x1b[') + key;
      this._sendText(seq.repeat(Math.min(Math.abs(n), 12)));
    } else {
      t.scrollLines(n);
    }
  }
  _fling(vy, x, y) {
    cancelAnimationFrame(this.flingFrame);
    let v = vy;
    const step = () => {
      if (Math.abs(v) < 0.4 || this.destroyed) return;
      this._scrollBy(v, x, y); v *= 0.94;
      this.flingFrame = requestAnimationFrame(step);
    };
    this.flingFrame = requestAnimationFrame(step);
  }

  _tap(x, y) {
    const t = this.term;
    if (t.modes.mouseTrackingMode !== 'none' && this.connected) {
      const c = this._cellAt(x, y), col = c.col + 1, row = c.row - t.buffer.active.viewportY + 1;
      this._sendText(this.sgrMouse ? `\x1b[<0;${col};${row}M\x1b[<0;${col};${row}m` : `\x1b[M${String.fromCharCode(32, 32 + col, 32 + row)}\x1b[M${String.fromCharCode(35, 32 + col, 32 + row)}`);
    }
    if (this.opts.onTap) this.opts.onTap(); else this.focusInput({ force: true });
  }

  _setupSelection() {
    const host = this.host;
    // Right click, long press, menu key: the menu that fits what is under the pointer (term-under.js, docs/DECISIONS.md 43)
    this.under = createUnder(this);
    // Strg + Mausrad: Schriftgroesse (nicht passiv, sonst zoomt der Browser die Seite)
    host.addEventListener('wheel', (e) => { const d = wheelZoom(e); if (d) { e.preventDefault(); e.stopPropagation(); this.zoom(d); } }, { passive: false, capture: true });
    // Meldet ein Programm die Maus (tmux, htop): ein Ziehen geht an das Programm. Einmal je Sitzung des Browsers der Hinweis, dass Umschalt + Ziehen markiert.
    host.addEventListener('mousedown', (e) => {
      if (e.button !== 0 || e.shiftKey || !this.term || this.term.modes.mouseTrackingMode === 'none' || this.shiftTipShown) return;
      this.shiftTipShown = true;
      try { if (sessionStorage.getItem('pd.termShiftTip')) return; sessionStorage.setItem('pd.termShiftTip', '1'); } catch { /* egal */ }
      this._banner(t('term.shiftTip'), 6000);
    }, true);
    // Finger: ziehen = scrollen (als Mausrad, dann funktionieren auch Programme mit Mausunterstuetzung), lange tippen = Wort waehlen und
    // dann ziehen = Auswahl erweitern, zwei Finger = Schriftgroesse. Ein kurzes Tippen bleibt ein Klick (Fokus, Tastatur).
    let g = null;
    const touchPoint = (t) => ({ x: t.clientX, y: t.clientY });
    host.addEventListener('touchstart', (e) => {
      if (e.target.closest('.term-menu, .term-dialog')) return;
      this.under.close();
      if (e.touches.length === 2) {
        clearTimeout(g?.timer);
        const [a, b] = e.touches;
        g = { mode: 'pinch', d0: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), f0: this.fontSize };
        return;
      }
      if (e.touches.length !== 1) return;
      const p = touchPoint(e.touches[0]);
      g = { mode: 'wait', sx: p.x, sy: p.y, lx: p.x, ly: p.y, rest: 0, timer: setTimeout(() => {
        if (!g || g.mode !== 'wait') return;
        const c = this._cellAt(g.sx, g.sy), w = this._wordAt(c.col, c.row);
        g.mode = 'select'; g.anchor = { col: w.start, row: c.row }; g.anchorEnd = { col: w.start + w.length - 1, row: c.row };
        // on an empty place nothing is marked: the menu is the general one
        g.empty = !(this.term.buffer.active.getLine(c.row)?.translateToString(false)[w.start] || ' ').trim();
        if (g.empty) this.term.clearSelection(); else this.term.select(w.start, c.row, w.length);
        try { navigator.vibrate?.(12); } catch { /* egal */ }
      }, 450) };
    }, { passive: true, capture: true });
    host.addEventListener('touchmove', (e) => {
      if (!g) return;
      if (g.mode === 'pinch' && e.touches.length === 2) {
        const [a, b] = e.touches;
        this.setFontSize(g.f0 * Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) / g.d0);
        e.preventDefault(); return;
      }
      if (e.touches.length !== 1) return;
      const p = touchPoint(e.touches[0]);
      if (g.mode === 'wait') {
        if (Math.hypot(p.x - g.sx, p.y - g.sy) < 9) return;
        clearTimeout(g.timer); g.mode = 'scroll';
      }
      if (g.mode === 'scroll') {
        const dy = p.y - g.ly; g.ly = p.y; g.lx = p.x;
        const now = performance.now();
        g.v = dy / Math.max(1, now - (g.lt || now - 16)); g.lt = now;       // Geschwindigkeit fuer das Nachlaufen
        this._scrollBy(-dy, p.x, p.y);
        e.preventDefault(); e.stopPropagation();
      } else if (g.mode === 'select') {
        g.dragged = true;
        const c = this._cellAt(p.x, p.y);
        const before = c.row < g.anchor.row || (c.row === g.anchor.row && c.col < g.anchor.col);
        this._selectRange(before ? g.anchorEnd : g.anchor, { col: c.col, row: c.row });
        e.preventDefault(); e.stopPropagation();
      }
    }, { passive: false, capture: true });
    const end = (e) => {
      if (!g) return;
      clearTimeout(g.timer);
      if (g.mode === 'scroll' && Math.abs(g.v || 0) > 0.3 && performance.now() - g.lt < 80) this._fling(-g.v * 16, g.lx, g.ly);   // Wischen: laeuft noch ein Stueck nach
      if (g.mode === 'wait' && e.type === 'touchend' && !e.touches.length) {
        // kurzes Tippen: bei Mausunterstuetzung des Programms ein Klick dorthin, sonst Tastatur (die Seite entscheidet) -- und kein Fokuswechsel durch xterm
        e.preventDefault();
        this._tap(g.sx, g.sy);
      }
      if (g.mode === 'select') {
        const p = { x: g.lx || g.sx, y: g.ly || g.sy };
        this.under.press(g.dragged ? e.changedTouches?.[0]?.clientX ?? p.x : g.sx, g.dragged ? e.changedTouches?.[0]?.clientY ?? p.y : g.sy, { dragged: !!g.dragged });
        e.preventDefault();
      }
      if (!e.touches.length) g = null;
    };
    host.addEventListener('touchend', end, { capture: true });
    host.addEventListener('touchcancel', end, { capture: true });
  }

  /* ---------- Warnung bei geaendertem Host-Schluessel ---------- */
  _hostKeyDialog(info) {
    const wrap = el('div', 'term-dialog');
    const box = el('div', 'box');
    box.setAttribute('role', 'alertdialog');
    box.appendChild(el('h2', '', t('term.keyChangedTitle')));
    box.appendChild(el('p', '', t('term.keyChangedBody')));
    const row = (label, value) => { const r = el('p', 'fp'); r.appendChild(el('span', '', label)); r.appendChild(el('code', '', value || '–')); box.appendChild(r); };
    row(t('term.keyPrevious'), info.previous);
    row(t('term.keyNow'), info.fingerprint);
    box.appendChild(el('p', 'hint', t('term.keyChangedHint')));
    const cancel = el('button', 'primary', t('common.cancel')); cancel.type = 'button';
    const trust = el('button', 'danger', t('term.keyTrust')); trust.type = 'button';
    cancel.addEventListener('click', () => { wrap.remove(); this._setState('error', { message: t('term.keyChangedAborted'), fatal: true }); });
    trust.addEventListener('click', () => { wrap.remove(); this.connect({ acceptHostKey: info.fingerprint }); });
    const actions = el('div', 'actions'); actions.append(cancel, trust);
    box.appendChild(actions);
    wrap.appendChild(box);
    this.host.appendChild(wrap);
    cancel.focus();
    this._setState('error', { message: t('term.keyChanged'), code: END_HOSTKEY, fatal: true, dialog: true });
  }
}
