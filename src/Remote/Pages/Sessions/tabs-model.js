/* =====================================================================
 * Which machines are open side by side (docs/PLAN-TABS.md), without a page (tests/frontend/session/tabs-model.test.mjs). A tab is { id, href }: the id counts up in the life of the page, the address is a session page
 * of this app. "start" is the list of connections, always there and first. Names are not kept: they come from the pages in the tabs.
 * ===================================================================== */
import { isSessionHref } from './desk-open.js';

export const START = 'start', MAX_TABS = 8;
const STORE = 'rs.tabs.open', PLACE = 'rs.tabs.place';

/** The machine of an address, whatever page of it: the same machine is not opened twice by a click on the list. */
export const machineOf = (href) => (/^\/session\/([0-9a-f-]{36})/i.exec(href || '')?.[1] || '').toLowerCase();

export class TabsModel {
  constructor() { this.tabs = []; this.front = START; this.last = []; this.seq = 0; }
  has(id) { return id === START || this.tabs.some((x) => x.id === id); }
  /** Opens the address, or brings the tab that already shows this machine to the front (another: always a new one). Returns { id, made } or null (not an address of a session, or full). */
  open(href, { another = false } = {}) {
    if (!isSessionHref(href)) return null;
    const there = another ? null : this.tabs.find((x) => machineOf(x.href) === machineOf(href));
    if (there) { this.show(there.id); return { id: there.id, made: false }; }
    if (this.tabs.length >= MAX_TABS) return null;
    const id = 't' + (++this.seq);
    this.tabs.push({ id, href }); this.show(id);
    return { id, made: true };
  }
  show(id) {
    if (!this.has(id) || id === this.front) return false;
    this.last = [this.front, ...this.last.filter((x) => x !== id && x !== this.front)];
    this.front = id;
    return true;
  }
  /** Closes a tab; when it was in front, the one looked at before it comes. */
  close(id) {
    const at = this.tabs.findIndex((x) => x.id === id);
    if (at < 0) return false;
    this.tabs.splice(at, 1); this.last = this.last.filter((x) => x !== id);
    if (this.front === id) { this.front = this.last.find((x) => this.has(x) && x !== START) || this.tabs[Math.min(at, this.tabs.length - 1)]?.id || START; this.last = this.last.filter((x) => x !== this.front); }
    return true;
  }
  /** The next (1) or the one before (-1), round and round, the list included. */
  step(dir) {
    const all = [START, ...this.tabs.map((x) => x.id)];
    return this.show(all[(all.indexOf(this.front) + dir + all.length) % all.length]);
  }
  /** Puts a tab before another one (null: at the end). */
  move(id, before) {
    const at = this.tabs.findIndex((x) => x.id === id);
    if (at < 0 || id === before) return false;
    const [tab] = this.tabs.splice(at, 1), to = before ? this.tabs.findIndex((x) => x.id === before) : -1;
    this.tabs.splice(to < 0 ? this.tabs.length : to, 0, tab);
    return true;
  }

  save(storage) { try { storage.setItem(STORE, JSON.stringify({ open: this.tabs.map((x) => x.href), front: this.tabs.findIndex((x) => x.id === this.front) })); } catch { /* this page only */ } }
  /** The tabs of this browser tab before a reload; anything that is no address of a session is left out. */
  static load(storage) {
    const m = new TabsModel();
    let o = null; try { o = JSON.parse(storage.getItem(STORE)); } catch { /* none */ }
    const list = o && Array.isArray(o.open) ? o.open.filter((h) => typeof h === 'string' && isSessionHref(h)).slice(0, MAX_TABS) : [];
    const ids = list.map((href) => m.open(href, { another: true }).id);
    m.last = []; m.front = ids[o && Number.isInteger(o.front) ? o.front : -1] || ids[0] || START;
    return m;
  }
}

/** Where the tabs stand on this device: 'top' (the default) or 'left'. */
export const loadPlace = (storage) => { try { return storage.getItem(PLACE) === 'left' ? 'left' : 'top'; } catch { return 'top'; } };
export const savePlace = (storage, place) => { try { storage.setItem(PLACE, place === 'left' ? 'left' : 'top'); } catch { /* this page only */ } };
