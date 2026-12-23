/* =====================================================================
 * The keyboard of a computer in a picture session. Keys are really held on the machine (Ctrl+click, Alt+drag, Shift+arrows); a hidden text field has the focus, so what the browser itself puts together (a dead
 * key and its letter, an input method) arrives as text, as in JulOS 0.37. No page here (tests/frontend/session/pc-keys.test.mjs): down/up answer whether the browser's own answer to the key is to be stopped.
 * ===================================================================== */
import { KS, charKeysym } from './keys-shortcuts.js';

export const MOD_CODES = { ShiftLeft: 0xffe1, ShiftRight: 0xffe2, ControlLeft: 0xffe3, ControlRight: 0xffe4, AltLeft: 0xffe9, AltRight: 0xffea, MetaLeft: 0xffeb, MetaRight: 0xffec, AltGraph: 0xfe03 };
const SHIFT = ['ShiftLeft', 'ShiftRight'], CTRL = ['ControlLeft', 'ControlRight'], ALT = ['AltLeft', 'AltRight', 'AltGraph'], META = ['MetaLeft', 'MetaRight'];
/**
 * The modifiers noted as held that an event says are not: their release never came (a window manager swallows the Alt of its own Alt+Tab). held: the codes; e: any key or mouse event.
 */
export function staleMods(held, e) {
  const graph = !!(e.getModifierState && e.getModifierState('AltGraph'));
  const up = [[CTRL, e.ctrlKey || graph], [SHIFT, e.shiftKey], [ALT, e.altKey || graph], [META, e.metaKey]].filter(([, on]) => !on).flatMap(([codes]) => codes);
  return [...held].filter((c) => c !== e.code && up.includes(c));
}
const isChar = (key) => [...String(key || '')].length === 1;

export class PcKeys {
  /** @param {{send: (down:boolean, sym:number)=>void, named: Record<string, number>}} o */
  constructor({ send, named }) { this.send = send; this.named = named; this.held = new Map(); this.dead = false; this.paste = null; }

  has(codes) { return codes.some((c) => this.held.has(c)); }
  release(codes) { for (const c of codes) if (this.held.has(c)) { this.send(false, this.held.get(c)); this.held.delete(c); } }
  tap(sym) { this.send(true, sym); this.send(false, sym); }

  /** Lets go of the modifiers the person no longer holds. */
  sync(e) { this.release(staleMods(this.held.keys(), e)); }

  /** 'stop': sent, the browser does nothing; 'paste': the browser's paste event follows; 'text': the hidden field puts it together (typed() follows). */
  down(e) {
    const altGr = !!(e.getModifierState && e.getModifierState('AltGraph'));
    if (e.isComposing) return 'text';
    if (e.key === 'Dead') { this.dead = true; return 'text'; }
    const plain = isChar(e.key);
    if (this.dead && plain) { this.dead = false; return 'text'; }        // the letter of the dead key: together they come as one text
    if (!(e.code in MOD_CODES)) this.dead = false;
    if (!altGr && ((e.ctrlKey || e.metaKey) && !e.altKey && String(e.key).toLowerCase() === 'v')) { this.paste = 'v'; return 'paste'; }
    if (!altGr && e.shiftKey && !e.ctrlKey && !e.altKey && e.key === 'Insert') { this.paste = 'insert'; return 'paste'; }
    if (altGr && plain) {
      // AltGr made this character: Windows holds Ctrl+Alt for it. On the machine the character alone is meant, with Ctrl held a terminal there would get a control code
      this.release(CTRL); this.release(ALT); this.tap(charKeysym(e.key));
      return 'stop';
    }
    const sym = MOD_CODES[e.code] || this.named[e.key] || (plain ? charKeysym(e.key) : 0);
    if (!sym) return 'text';
    if (!this.held.has(e.code)) this.held.set(e.code, sym);       // the same one comes up, whatever Shift does meanwhile
    this.send(true, this.held.get(e.code));
    return 'stop';
  }

  up(e) {
    const sym = this.held.get(e.code);
    if (sym === undefined) return false;
    this.held.delete(e.code); this.send(false, sym);
    return true;
  }

  /** What the browser put together. */
  typed(text) { this.dead = false; for (const ch of String(text || '')) this.tap(ch === '\n' ? KS.enter : charKeysym(ch)); }

  /** Presses the paste key the person used. A Ctrl or Shift that is still held stays held afterwards (Ctrl held, V, then S saves); the Command key of a Mac is no Ctrl for the machine. */
  pressPaste() {
    this.release(META);
    const insert = this.paste === 'insert', need = insert ? SHIFT : CTRL, sym = insert ? MOD_CODES.ShiftLeft : MOD_CODES.ControlLeft, key = insert ? KS.insert : charKeysym('v');
    if (this.has(need)) { this.tap(key); return; }
    this.send(true, sym); this.tap(key); this.send(false, sym);
  }

  /** The page lost the keys: the caller has released everything on the machine. */
  clear() { this.held.clear(); this.dead = false; }
}
