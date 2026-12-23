// A very small DOM for the tests of the vault's interface in node (no browser, no package): elements with children, attributes, events and the focus. The texts are the real ones of Texts/en.txt, as VaultTexts.cs
// writes them into #vt-texts.
import { readFileSync } from 'node:fs';

export class El extends EventTarget {
  constructor(tag, doc) { super(); this.ownerDocument = doc; this.tagName = String(tag).toUpperCase(); this.children = []; this.attrs = {}; this.style = {}; this.dataset = {}; this.className = ''; this.hidden = false; this.disabled = false; this.name = ''; this.value = ''; this.parentNode = null; this._text = ''; }
  get textContent() { return this._text + this.children.map((c) => c.textContent).join(''); }
  set textContent(t) { this.children = []; this._text = String(t); }
  get classList() {
    const list = () => this.className.split(/\s+/).filter(Boolean), set = (a) => { this.className = a.join(' '); };
    return { add: (...c) => set([...new Set([...list(), ...c])]), remove: (...c) => set(list().filter((x) => !c.includes(x))), contains: (c) => list().includes(c), toggle: (c, on) => set(on ? [...new Set([...list(), c])] : list().filter((x) => x !== c)) };
  }
  append(...n) { for (const x of n) { if (!x || typeof x !== 'object') continue; x.parentNode = this; this.children.push(x); } }
  prepend(...n) { this.append(...n); this.children.unshift(...this.children.splice(this.children.length - n.length)); }
  replaceChildren(...n) { for (const c of this.children) c.parentNode = null; this.children = []; this._text = ''; this.append(...n); }
  remove() { if (this.parentNode) this.parentNode.children = this.parentNode.children.filter((x) => x !== this); this.parentNode = null; }
  setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'class') this.className = String(v); }
  getAttribute(k) { return this.attrs[k] ?? null; }
  focus() { this.ownerDocument.activeElement = this; }
  /** A press: a disabled element does not react, as in a browser. */
  click() { if (!this.disabled) this.dispatchEvent(new Event('click')); }
  getBoundingClientRect() { return { left: 0, top: 0, right: 800, bottom: 600, width: 800, height: 600 }; }
}

export function installDom() {
  const texts = new Map(readFileSync(new URL('../../../src/Remote/Texts/en.txt', import.meta.url), 'utf8').split('\n')
    .map((l) => /^(vt\.[\w.]+) = (.*)$/.exec(l)).filter(Boolean).map((m) => ['data-t-' + m[1].replace(/[._]/g, '-'), m[2]]));
  const doc = { activeElement: null };
  doc.createElement = (t) => new El(t, doc);
  doc.createElementNS = (_, t) => new El(t, doc);
  doc.getElementById = (id) => (id === 'vt-texts' ? { getAttribute: (k) => texts.get(k) ?? null } : null);
  doc.documentElement = { clientHeight: 800 };
  globalThis.document = doc;
  globalThis.addEventListener ??= () => {};
  return doc;
}

/** Every element below `node` (itself included) that fits. */
export function all(node, fits) { return [...(fits(node) ? [node] : []), ...node.children.flatMap((c) => all(c, fits))]; }
export const byClass = (node, cls) => all(node, (n) => n.classList.contains(cls));
/** The element with this focus key. */
export const byKey = (node, key) => all(node, (n) => n.dataset.f === key)[0] ?? null;
/** Lets the promises and the async steps that were started run to their end. */
export const settle = () => new Promise((r) => setTimeout(r, 5));
