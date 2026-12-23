/* =====================================================================
 * Ctrl+V in a picture session, as in JulOS 0.37 (paste-rules.js, clip-sync.js) and as a Windows client does it: decisions without a page (tests/frontend/session/pc-paste.test.mjs).
 *   What is in the clipboard of this device (classifyPaste), does the machine hold the newer copy itself (MachineCopy), and has the machine taken the new list, so that the key may be pressed (PasteGate).
 * ===================================================================== */
import { NOTE } from './clipdiag.js';

export const PASTE_WAIT_MS = 120;           // a server or a machine that never tells: a fixed pause
export const PASTE_TIMEOUT_MS = 1500;       // a server that tells, but this time nothing came

/**
 * 'files': copied files, or a picture alone (a screenshot); 'text'; 'none'. Excel, Word and Outlook put a picture of the cells beside the text, a web page its picture beside the HTML: that is pasting text.
 * Files of a file manager come alone, or with their names as the text.
 */
export function classifyPaste({ types = [], files = [], plain = '' }) {
  const text = String(plain || '');
  if (!files.length) return text ? 'text' : 'none';
  if (!text) return 'files';
  if ([...types].includes('text/html')) return 'text';
  const names = new Set([...files].map((f) => f.name));
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  const last = (l) => l.slice(Math.max(l.lastIndexOf('/'), l.lastIndexOf('\\')) + 1);
  return lines.length && lines.every((l) => names.has(last(l))) ? 'files' : 'text';
}

const same = (a, b) => String(a).replace(/\r\n/g, '\n') === String(b).replace(/\r\n/g, '\n');

/**
 * What was copied on the machine last and still lies there. Its files, pictures and formatting would be lost if the plain text of this device were written over them. Once the person was elsewhere (left) or
 * copied something on this device, the device may hold something newer, so the device wins.
 */
export class MachineCopy {
  constructor() { this.copy = null; }
  text(text, { focused = true } = {}) { this.copy = { kind: 'text', text, written: false, left: !focused }; }
  image({ focused = true } = {}) { this.copy = { kind: 'image', written: false, left: !focused }; }
  files(count, { focused = true } = {}) { this.copy = count ? { kind: 'files', left: !focused } : null; }
  /** The text or the picture now lies in the clipboard of this device too. */
  written(kind) { if (this.copy && this.copy.kind === kind) this.copy.written = true; }
  /** The page lost the focus, or the person copied on this device. */
  away() { if (this.copy) this.copy.left = true; }
  /** Something of this device went to the machine, or the session is another one. */
  replaced() { this.copy = null; }
  /** Is pressing the key enough? device: { kind (classifyPaste), plain }. */
  holds(device) {
    const c = this.copy;
    if (!c) return false;
    if (c.kind === 'image') return !c.left && (c.written || device.kind !== 'files');      // the picture on the device is the one of the machine
    if (c.kind === 'files') return !c.left && device.kind !== 'files';
    if (device.kind === 'files') return false;
    if (device.kind === 'text' && same(device.plain, c.text)) return true;
    return !c.written && !c.left;
  }
}

/** The key only after the machine took the new list, else it pastes the text before. */
export class PasteGate {
  constructor({ setTimer = (f, ms) => setTimeout(f, ms), clearTimer = (h) => clearTimeout(h), now = () => Date.now() } = {}) {
    this.setTimer = setTimer; this.clearTimer = clearTimer; this.now = now; this.taken = 0; this.acks = false; this.waiting = new Set();
  }
  /** A new connection: whether its server tells is only known from its first note. */
  connected() { this.acks = false; this.settle('timer'); }
  note(n) {
    if (n.acks) this.acks = true;
    if (n.note === NOTE.listAccepted) { this.taken = this.now(); this.settle('accepted'); }
    else if (n.note === NOTE.listRefused) this.settle('refused');
  }
  /** Asked right after the text went out: 'accepted', 'refused', 'timeout' or 'timer'. since: when the sending of files began, whose list may have been taken before they were all there. */
  wait(since = 0) {
    if (since && this.taken >= since) return Promise.resolve('accepted');
    return new Promise((resolve) => {
      const w = { resolve };
      w.timer = this.setTimer(() => { this.waiting.delete(w); resolve(this.acks ? 'timeout' : 'timer'); }, this.acks ? PASTE_TIMEOUT_MS : PASTE_WAIT_MS);
      this.waiting.add(w);
    });
  }
  settle(result) { for (const w of this.waiting) { this.clearTimer(w.timer); w.resolve(result); } this.waiting.clear(); }
}
