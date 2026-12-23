/* =====================================================================
 * Two clipboards, one rule: the newest copy wins, and what we put there ourselves never comes back as new (the owner, 23 Dec 2026; docs/DECISIONS.md 44). Without a page: tests/frontend/session/clip-order.test.mjs.
 * Neither side tells a time, so the order comes from what changed: a signature of what each side held last. The machine tells every copy; this device is looked at when the page gets the focus or something is pasted.
 * ===================================================================== */

export const textSig = (text) => (text ? { t: String(text).replace(/\r\n/g, '\n') } : null);
/** Files and folders by path and size; a folder is named by what is in it, an empty one by itself. */
export const fileSig = (list) => {
  const all = [...(list || [])], f = all.filter((x) => !x.dir).map((x) => `${x.name}:${x.size}`);
  for (const d of all) if (d.dir && !all.some((x) => x.name.startsWith(d.name + '/'))) f.push(d.name + '/');
  return f.length ? { f: f.sort().join('|') } : null;
};
/** The same for what this device sends: entries { path, file } or { path, dir } (clip-send.js). */
export const itemSig = (items) => fileSig((items || []).map((i) => ({ name: i.path, size: i.file ? i.file.size : 0, dir: !i.file })));
/** A picture by its shape and 16 x 16 samples: it is encoded again and made smaller on the way, so bytes and size say nothing. */
export const pictureSig = (w, h, rgb) => (w > 0 && h > 0 ? { p: w / h, rgb } : null);

export function sameClip(a, b) {
  if (!a || !b) return false;
  if ('t' in a || 't' in b) return a.t === b.t;
  if ('f' in a || 'f' in b) return a.f === b.f;
  if (Math.abs(a.p - b.p) > a.p * 0.02 || a.rgb.length !== b.rgb.length) return false;
  let off = 0;
  for (let i = 0; i < a.rgb.length; i++) off += Math.abs(a.rgb[i] - b.rgb[i]);
  return off / a.rgb.length < 6;
}

/** So long after something went to the machine it may still come back from there by itself (a clipboard manager, the picture helper). */
const SETTLED_MS = 2000, BY_HAND_MS = 3000;
/** What a machine tells so soon after the connection began lay there before: nobody has just copied it. */
const OLD_MS = 3000;

export class ClipOrder {
  constructor(now = () => Date.now()) { this.now = now; this.device = null; this.machine = null; this.newest = ''; this.sentAt = this.handAt = this.beganAt = this.seenAt = -Infinity; }
  /** The person pressed a key or a button in the session: a copy that follows may be theirs. */
  hand() { this.handAt = this.now(); }
  /** The machine tells a copy: 'new', or 'known' for what it holds already or held before this connection. The same content again is new only when the person has just done something there and it is not our own on its way back. */
  machineCopied(sig) {
    const t = this.now(), byHand = t - this.handAt < BY_HAND_MS && this.handAt >= this.beganAt;
    if (!byHand && t - this.beganAt < OLD_MS) { this.machine = sig; this.newest = 'device'; return 'known'; }
    if (sig && sameClip(sig, this.machine) && !(byHand && t - this.sentAt > SETTLED_MS)) return 'known';
    this.machine = sig; this.newest = 'machine';
    return 'new';
  }
  /** What the machine copied now lies here too. */
  delivered(sig) { this.device = sig; this.seenAt = this.now(); }
  /** This goes to the machine (told before it goes, since it may come back at once); whether from this device's clipboard or picked from the history, it is now the newest there. */
  sent(sig) { this.machine = sig; this.newest = 'machine'; this.sentAt = this.now(); }
  /** It did not arrive: what the machine holds is unknown. */
  failed() { this.machine = null; }
  /** The person copied something in this very page. */
  copiedHere() { this.device = null; }
  /** What this device holds now: 'new' when it changed since it was last known, then it is the newest of both; else 'same'. */
  look(sig) {
    if (!sig || sameClip(sig, this.device)) return 'same';
    this.device = sig; this.seenAt = this.now();          // since when this content is known here (clip-files.js)
    if (sameClip(sig, this.machine)) return 'same';
    this.newest = 'device';
    return 'new';
  }
  /** Something is pasted into the machine: 'send' what this device holds first, or only the 'key', because the machine's own copy is the newest (with its files and its formatting). */
  paste(sig) {
    this.look(sig);
    if (!this.machine) return 'send';
    return sig && this.newest === 'device' && !sameClip(sig, this.machine) ? 'send' : 'key';
  }
  /** A connection began. resumed: the same session of the machine, so what it holds is still known. */
  connected(resumed) { if (resumed) return; this.machine = null; this.newest = 'device'; this.sentAt = -Infinity; this.beganAt = this.now(); }
}

/** A key that copies on the machine. */
export const copies = (e) => {
  const k = String(e.key || '').toLowerCase(), ctrl = e.ctrlKey || e.metaKey;
  return !!ctrl && !e.altKey && !e.repeat && (k === 'c' || k === 'x' || (k === 'insert' && !e.shiftKey));
};

/** How long a copy begun by a key waits for its text. */
export const EARLY_MS = 2500;
/** Once the window was left the person may soon copy elsewhere: only a text that is all but there still counts. */
export const EARLY_LEFT_MS = 700;
/**
 * The browser lets a page write the clipboard only while its window has the focus, but the text of the machine comes a moment after Ctrl+C: who changed the window at once got the old text ("only sometimes").
 * A write BEGUN with the focus may finish later (measured in Chromium, 23 Dec 2026), so it begins with the key and gets its text when it is there; when nothing comes the clipboard stays as it is.
 */
export class EarlyWrite {
  constructor({ nav = globalThis.navigator, Item = globalThis.ClipboardItem, focused = () => document.hasFocus(), later = (f, ms) => setTimeout(f, ms), unlater = (h) => clearTimeout(h) } = {}) {
    Object.assign(this, { nav, Item, focused, later, unlater }); this.open = null;
  }
  begin() {
    if (!this.Item || !this.nav?.clipboard?.write || !this.focused()) return false;
    this.drop();
    const o = this.open = {};
    const text = new Promise((give, refuse) => { o.give = give; o.refuse = refuse; });
    text.catch(() => {});
    o.timer = this.later(() => { if (this.open === o) this.drop(); }, EARLY_MS);
    try { o.done = this.nav.clipboard.write([new this.Item({ 'text/plain': text })]).then(() => true, () => false); } catch { this.unlater(o.timer); this.open = null; return false; }
    return true;
  }
  /** The text is there: true when it lies in the clipboard, false when it does not (or none was begun): then it is written the ordinary way. */
  async finish(text) {
    const o = this.open;
    if (!o) return false;
    this.open = null; this.unlater(o.timer);
    o.give(new Blob([text], { type: 'text/plain' }));
    return o.done;
  }
  /** The page lost the focus. */
  left() { const o = this.open; if (!o) return; this.unlater(o.timer); o.timer = this.later(() => { if (this.open === o) this.drop(); }, EARLY_LEFT_MS); }
  drop() { const o = this.open; if (!o) return; this.open = null; this.unlater(o.timer); o.refuse(new Error('nothing copied')); }
}
