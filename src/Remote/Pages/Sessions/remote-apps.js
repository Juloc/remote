/* =====================================================================
 * The windows and programs of the remote machine for the window bar: computing only, no DOM. The window list and the program list of the agent (/v1/windows, /v1/apps) become
 * the entries of the bar, one per program with its windows; the work area the agent reports tells where the machine's own panel lies, so it can be cut out of the picture.
 * Moved from JulOS 0.37 (remote-apps.js, without the pinned programs: they were kept by the server of JulOS). Everything that comes from the agent is foreign text:
 * set with textContent, an icon only as the src of an image (iconSrc). Tests: tests/frontend/session/remote-apps.test.mjs.
 * ===================================================================== */

/** The biggest icon the agent may send (bytes of the PNG); a bigger one is not shown. */
export const ICON_MAX_BYTES = 16 * 1024;

const lower = (s) => (typeof s === 'string' ? s.toLowerCase() : '');
const bareId = (id) => lower(id).replace(/\.desktop$/, '');
/** A name from the agent is text or nothing: a number or an object (foreign data) is no name. */
const text = (v) => (typeof v === 'string' ? v : '');
const firstWord = (name) => lower(name).trim().split(/\s+/)[0] || '';

/**
 * Das Programm zu einem Fenster: zuerst die Fensterklasse der .desktop-Datei (wmclass, Agent 0.10.0), dann die Kennung ohne ".desktop",
 * dann das erste Wort des Namens, jeweils ohne Gross- und Kleinschreibung. Jede Regel prueft alle Programme, bevor die naechste dran ist.
 * @returns das Programm oder null
 */
export function matchApp(win, apps) {
  const cls = lower(win && win.class);
  if (!cls || !Array.isArray(apps)) return null;
  return apps.find((a) => a && lower(a.wmclass) === cls)
    || apps.find((a) => a && bareId(a.id) === cls)
    || apps.find((a) => a && firstWord(a.name) === cls)
    || null;
}

/**
 * Eintraege des Docks. Schluessel = Programmkennung, wenn das Programm bekannt ist, sonst "class:<Klasse>".
 * Reihenfolge: angeheftete in der Reihenfolge der Person, dann laufende in der Reihenfolge ihres ersten Erscheinens.
 * prev = die Schluessel der vorigen Abfrage (in ihrer Reihenfolge): wer schon da war, behaelt seinen Platz, auch wenn sein erstes Fenster zugeht.
 * @returns [{ key, appId?, name, icon, windows: [{ id, title, active, minimized }], pinned, running, active }]
 */
export function groupWindows(windows, apps, pins, prev = []) {
  apps = Array.isArray(apps) ? apps : [];
  const byId = new Map(apps.filter((a) => a && typeof a.id === 'string').map((a) => [a.id, a]));
  const groups = new Map();
  for (const w of Array.isArray(windows) ? windows : []) {
    if (!w || !Number.isSafeInteger(w.id)) continue;
    const app = matchApp(w, apps);
    const key = app ? app.id : 'class:' + lower(w.class || w.app || '?');
    let g = groups.get(key);
    if (!g) {
      g = { key, name: app ? app.name : (text(w.app) || text(w.class) || '?'), icon: (app && app.icon) || w.icon || '', windows: [], pinned: false, running: true, active: false };
      if (app) g.appId = app.id;
      groups.set(key, g);
    }
    g.windows.push({ id: w.id, title: typeof w.title === 'string' ? w.title : '', active: !!w.active, minimized: !!w.minimized });
    if (w.active) g.active = true;
    if (!g.icon && w.icon) g.icon = w.icon;
  }
  const out = [];
  for (const id of Array.isArray(pins) ? pins : []) {
    if (typeof id !== 'string' || out.some((e) => e.key === id)) continue;
    const app = byId.get(id);
    const g = groups.get(id) || { key: id, appId: id, name: app ? app.name : id.replace(/\.desktop$/, ''), icon: (app && app.icon) || '', windows: [], running: false, active: false };
    out.push({ ...g, pinned: true });
    groups.delete(id);
  }
  const rank = new Map((Array.isArray(prev) ? prev : []).map((k, i) => [k, i]));
  const rest = [...groups.values()];
  const seen = rest.filter((g) => rank.has(g.key)).sort((a, b) => rank.get(a.key) - rank.get(b.key));
  return [...out, ...seen, ...rest.filter((g) => !rank.has(g.key))];
}

/**
 * Die Leiste der VM aus dem Arbeitsbereich, den der Agent meldet (Agent 0.12.0, /v1/windows workarea): { side, p } fuer die Seite mit dem
 * breitesten Rand ausserhalb des Arbeitsbereichs, oder null (keine Leiste, nichts zu lesen, unplausibel). Die Leiste wird damit aus dem Bild
 * geschnitten (desktop-taskbar-geom.js), ohne am Rechner etwas zu aendern. Nur eine Seite: eine zweite Leiste bleibt im Bild.
 * wa: { x, y, w, h, mw, mh } in Pixeln der VM, x und y relativ zum Bildschirm.
 */
export function panelFromWorkarea(wa) {
  if (!wa || typeof wa !== 'object') return null;
  const n = (v) => (Number.isFinite(v) ? Math.round(v) : NaN);
  const x = n(wa.x), y = n(wa.y), w = n(wa.w), h = n(wa.h), mw = n(wa.mw), mh = n(wa.mh);
  if ([x, y, w, h, mw, mh].some(Number.isNaN) || w <= 0 || h <= 0 || mw <= 0 || mh <= 0 || x < 0 || y < 0 || x + w > mw || y + h > mh) return null;
  const sides = [['top', y, mh], ['bottom', mh - y - h, mh], ['left', x, mw], ['right', mw - x - w, mw]];
  const [side, p, len] = sides.reduce((a, b) => (b[1] > a[1] ? b : a));
  if (p < 8 || p > Math.min(400, len / 2)) return null;            // zu duenn fuer eine Leiste, oder mehr als die halbe Flaeche
  return { side, p };
}

/**
 * Was ein Klick auf einen Eintrag tut: 'launch' (laeuft nicht), 'activate' (ein Fenster, nicht vorn), 'minimize' (ein Fenster, vorn), 'list' (mehrere Fenster).
 */
export function clickAction(entry) {
  const ws = (entry && entry.windows) || [];
  if (!ws.length) return 'launch';
  if (ws.length > 1) return 'list';
  return ws[0].active && !ws[0].minimized ? 'minimize' : 'activate';
}

/**
 * Symbol vom Agenten als Bildadresse, nur wenn es sauberes Base64 ist und das Bild hoechstens 16 KB hat; sonst null (dann das allgemeine Symbol).
 * Der Wert kommt von der Ziel-Maschine: nie in HTML-Text einsetzen, nur als src eines Bildes.
 */
export function iconSrc(b64) {
  if (typeof b64 !== 'string' || !b64 || b64.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) return null;
  const bytes = (b64.length / 4) * 3 - (b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0);
  return bytes > ICON_MAX_BYTES ? null : 'data:image/png;base64,' + b64;
}


/**
 * The letter on a chip whose program sent no icon (docs/USER-TEST-2026-12-12.md fault 5): the first letter or digit of the
 * program's name, else of its first window's title, in capitals; "?" when there is none. The same program always gives the same letter.
 */
export function chipLetter(g) {
  const pick = (s) => { for (const ch of Array.from(typeof s === 'string' ? s : '')) if (/[\p{L}\p{N}]/u.test(ch)) return ch.toLocaleUpperCase(); return ''; };
  return pick(g && g.name) || pick(g && g.windows && g.windows[0] && g.windows[0].title) || '?';
}

/** The programs of the machine for a list (the "+" of the bar, "Start a program" of the menu, the phone's sheet): sorted by name, at most 80, each with its label cut to 60. @returns [{ id, label }] */
export function appChoices(apps) {
  const list = Array.isArray(apps) ? apps.filter((a) => a && typeof a.name === 'string') : [];
  return [...list].sort((x, y) => x.name.localeCompare(y.name)).slice(0, 80).map((p) => ({ id: p.id, label: p.name.slice(0, 60) }));
}

/** What a redraw of the window bar depends on: the same text means the same picture, so the bar is left alone (PC and phone use the same). */
export const windowsSignature = (groups) => groups.map((g) => [g.key, g.name, g.active ? 1 : 0, g.windows.map((x) => [x.id, x.minimized ? 1 : 0, x.title].join(':')).join(','), (g.icon || '').length].join('|')).join('||');

/** Whether every window of a program is minimised (its button is dimmed). */
export const allMinimized = (g) => !!(g.windows.length && g.windows.every((x) => x.minimized));
