/* =====================================================================
 * What a session tells the JulOS desk (DECISIONS 32, the owner's reference of 18 Dec, his decision of 22 Dec "one remote icon, one bar"): its name, the programs of the machine and
 * which one is in front, so the taskbar's remote group shows them; and what the desk may ask back (activate, minimise, close a window). Computing only, no DOM, no message
 * (tests/frontend/session/desk-feed.test.mjs). desk-link.js sends it through the base's helper (window.baseDesk) once the desk said it can take it.
 *
 * Binding (no action on the wrong machine): every (re)connect of a page gets a new session id "<connection>.<n>"; the desk names the session and the window of the row a person used,
 * and an ask is taken only when its session is the current one AND its window is in the window list the agent gave last. Anything else (an old menu after a reconnect, a window that
 * closed, a session of another window, a made-up id) is dropped.
 * ===================================================================== */

import { iconSrc } from './remote-apps.js';
import { menusOf } from './session-actions.js';

/** The shape of every id the desk takes (session, window, program). */
export const ID_RE = /^[A-Za-z0-9._:-]{1,64}$/;
export const MAX_WINDOWS = 64;
export const MAX_TEXT = 120;
export const MAX_PROGRAMS = 80;
/** What the desk may ask about the session as a whole, without a window: the page decides whether it can (a lost line takes no Ctrl+Alt+Del). */
const WHOLE = ['end', 'again', 'cad'];
export const ACTIONS = ['activate', 'minimise', 'close', 'launch', 'pin', 'order', ...WHOLE];

const cut = (s) => { const c = Array.from(String(s).replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, ' ').trim()); return c.length > MAX_TEXT ? c.slice(0, MAX_TEXT).join('').trim() : c.join(''); };

/** The id of a window of the agent as the desk gets it, or null (the agent gives whole numbers; anything else is foreign). */
export function windowId(v) {
  return Number.isSafeInteger(v) && v >= 0 ? String(v) : null;
}

/** The program a window belongs to, as an id of the desk: the program key of the window bar, lower case, other signs as "-". */
export function programId(key) {
  const s = String(key || '').toLowerCase().replace(/[^a-z0-9._:-]+/g, '-').slice(0, 64);
  return ID_RE.test(s) ? s : 'app';
}

/** The session id of the n-th connect of a page: "<connection>.<n>". */
export function sessionId(connection, n) {
  const s = `${connection}.${n}`;
  return ID_RE.test(s) ? s : null;
}

/**
 * The windows for the desk from the groups of the window bar (remote-apps.js groupWindows): [{ id, app, title, min }], at most MAX_WINDOWS, plus the id of the one in front (or '').
 * A window without a usable id is left out. The title is plain text (the desk sets textContent), the program's name when the window has none.
 */
export function deskWindows(groups) {
  const windows = [];
  let front = '';
  for (const g of Array.isArray(groups) ? groups : []) {
    for (const w of g && Array.isArray(g.windows) ? g.windows : []) {
      const id = windowId(w && w.id);
      if (!id || windows.length >= MAX_WINDOWS || windows.some((x) => x.id === id)) continue;
      windows.push({ id, app: programId(g.key), title: cut(w.title || g.name || ''), min: !!w.minimized });
      if (w.active && !w.minimized) front = id;
    }
  }
  return { windows, front };
}

/**
 * The programs the desk may ask to start (from "Programs · <machine>" or a pinned program's key): the desk's program id -> the agent's own id. Only programs the agent named
 * (a running program it knows, or one of its program list) can be started; a window class alone cannot.
 */
export function launchable(groups, apps) {
  const out = new Map();
  for (const g of Array.isArray(groups) ? groups : []) if (g && typeof g.appId === 'string' && g.appId) out.set(programId(g.key), g.appId);
  for (const a of Array.isArray(apps) ? apps : []) if (a && typeof a.id === 'string' && a.id) out.set(programId(a.id), a.id);
  return out;
}

/**
 * What stands beside the windows for the group of this session in the taskbar (base decision 969): { path, mark, programs, pins }. programs: name and picture of every program that runs or is pinned, then the others of the
 * machine for the menu; a picture only as a small PNG (iconSrc). Everything here comes from the machine and is plain text for the desk.
 * @param a { path, colour, label, terminal, groups (groupWindows with the pins), apps (the agent's program list) }
 */
export function deskGroup(a) {
  const programs = [], pins = [], seen = new Set();
  const add = (key, name, icon) => {
    const app = programId(key);
    if (seen.has(app) || programs.length >= MAX_PROGRAMS) return;
    seen.add(app);
    const src = iconSrc(icon);
    programs.push({ app, name: cut(name || ''), ...(src ? { icon: src } : {}) });
  };
  for (const g of a.groups || []) { add(g.key, g.name, g.icon); if (g.pinned && !pins.some((x) => x.app === programId(g.key))) pins.push({ app: programId(g.key), title: cut(g.name || '') }); }
  for (const x of [...(Array.isArray(a.apps) ? a.apps : [])].filter((x) => x && typeof x.id === 'string' && typeof x.name === 'string').sort((x, y) => x.name.localeCompare(y.name))) add(x.id, x.name, x.icon);
  const colour = Number(a.colour);
  return {
    path: a.path, programs, pins,
    mark: { ...(a.colour !== '' && Number.isInteger(colour) && colour >= 0 && colour <= 9 ? { colour } : {}), label: String(a.label || ''), kind: a.terminal ? 'terminal' : 'desktop' },
  };
}

/** The tabs of a terminal as windows of its group, from two on (one alone is the session itself): tabs [{ id, title }], front: the id of the one that is seen. */
export function tabWindows(tabs, front) {
  if (!Array.isArray(tabs) || tabs.length < 2) return { windows: [], front: '' };
  const windows = tabs.slice(0, MAX_WINDOWS).map((x) => ({ id: String(x.id), app: 'terminal', title: cut(x.title || ''), min: false }));
  return { windows, front: windows.some((w) => w.id === String(front)) ? String(front) : '' };
}

/** A signature of what the desk was told, so the same list is not sent again every 2 s. */
export function feedSignature(session, name, list, more = null) {
  return JSON.stringify([session, name, list.windows, list.front, ...(more ? [more.path, more.mark, more.pins, more.programs.map((p) => [p.app, p.name, (p.icon || '').length])] : [])]);
}

/**
 * What the desk asks, or null (drop it): { action, id } when the ask is for the current session and a window of the list the desk was told last; { action: 'launch', app } for a program the agent named.
 * { action: 'pin', app, on } and { action: 'order', apps } name the agent's own ids too; end, again and cad mean the session as a whole.
 * @param ask      { action, session, id } as the desk sent it
 * @param current  { session: the current session id or '' while not connected, windows: the ids of the list told last, apps: launchable() of the last answer }
 */
export function acceptAsk(ask, current) {
  if (!ask || typeof ask !== 'object' || !current || !current.session) return null;
  if (!ACTIONS.includes(ask.action) || ask.session !== current.session) return null;
  if (WHOLE.includes(ask.action)) return { action: ask.action };
  const known = (x) => (typeof x === 'string' && ID_RE.test(x) && current.apps ? current.apps.get(x) : undefined);
  if (ask.action === 'launch') { const app = known(ask.app); return app ? { action: 'launch', app } : null; }
  if (ask.action === 'pin') { const app = known(ask.app); return app && typeof ask.on === 'boolean' ? { action: 'pin', app, on: ask.on } : null; }
  if (ask.action === 'order') { const apps = Array.isArray(ask.apps) ? ask.apps.slice(0, MAX_PROGRAMS).map(known).filter(Boolean) : []; return apps.length ? { action: 'order', apps } : null; }
  if (typeof ask.id !== 'string' || !ID_RE.test(ask.id) || !current.windows.includes(ask.id)) return null;
  return { action: ask.action, id: ask.id };
}

/** About how wide the desk draws these tools beside its own keys, in px (words of 13.5 px, a sign of 19 px, the padding of ProgramBar). The numbers count with their full length, so the words do not come and go with them.
 * A guess on the safe side: the desk itself measures and lets go of what does not fit. */
export const roomOf = (tools, terminal) => 120 + tools.reduce((n, x) => n + 18 + (x.icon ? 25 : 0) + (x.meter === undefined ? 0 : 60) + (x.pill ? 56 : 0) + 6.7 * (x.id === 'numbers' ? (terminal ? 7 : 30) : Array.from(x.text || '').length), 0);

/** From this window width on each load stands with its name ("CPU 23 %"), as the approved form has it in a wide window; narrower, the sign says what it is. */
export const NAMES_FROM = 1600;

/** What the desk leaves out first when the title bar gets full (the smallest number); the processor has none and stays. */
const GIVE = { disk: 1, ram: 2 };
const SIGN_OF = { cpu: 'cpu', ram: 'memory', disk: 'disk' };

/**
 * The tools of the bar as the desk draws them in the title bar (base.desk.bar): plain data, fixed icon names, text only. The same entries as the bar of the page, in its order (session-actions.js): the machine's name with the list
 * to switch, then Connection, Keys, Screen (a terminal: Terminal), Sound (only RDP), Files and Clipboard. A press opens the page's own menu under the tool.
 * A desk with groups (rich) also draws the mark, the numbers at the right, the sign for the keys, the microphone and what is on its way (base.desk.bar of the base, the approved plan part 1).
 * A desk that can 'tray' draws the menus in one set-in bar with the open one raised, one that can 'meter' the load as sizes with their bars (docs/DECISIONS.md 58); without them it gets what it knows.
 * One that can 'give' folds alone, because only it can measure.
 * @param a { tray, meter, give, t, name, kind: 'rdp'|'vnc'|'ssh', state: 'ok'|'warn'|'off', rich, mark, live: { load: [{ id, label, percent, tone }], loadTitle, numbers, tone, keys, mic, sound, part }, width: of the window }
 */
export function barTools(a) {
  const t = a.t, live = a.live || {}, on = (v) => (v ? { on: true } : {});
  // a desk before the groups draws only these and drops the whole bar for another name
  const old = ['keyboard', 'monitor', 'clipboard', 'folder', 'volume'], known = (name) => (a.rich || old.includes(name) ? { icon: name } : {});
  const icon = { net: a.tray ? 'plug' : 'wifi', keys: 'keyboard', screen: 'monitor', term: 'terminal', sound: a.rich && live.sound === false ? 'volume-off' : 'volume', files: 'folder', clip: 'clipboard' };
  const more = !a.rich ? {} : { keys: on(live.keys), sound: live.mic ? { dot: 'rec' } : {}, files: live.part > 0 ? { part: Math.min(100, Math.round(live.part * 100)) } : {} };
  const state = ['ok', 'warn', 'off'].includes(a.state) ? a.state : 'off';
  const tools = [
    { id: 'session', pill: true, ...(a.rich && a.mark ? { mark: a.mark } : { dot: state }), text: cut(a.name || ''), label: cut(t('rs.js.sm.switch') + ': ' + (a.name || '')), chevron: true },
    ...menusOf({ kind: a.kind }).map((m) => ({ id: m.id, ...known(icon[m.id]), text: t(m.text), label: t(m.text), ...more[m.id], ...(a.tray ? { tray: 'menu', ...(live.open === m.id ? { open: true } : {}) } : {}) })),
    ...(a.rich ? (live.load || []) : []).map((x) => ({ id: 'load-' + x.id, end: true, ...(a.meter ? { icon: SIGN_OF[x.id], text: cut(a.width >= NAMES_FROM ? `${x.label} ${x.text}` : x.text), meter: x.percent, ...(a.give && GIVE[x.id] ? { give: GIVE[x.id] } : {}) } : { text: cut(`${x.label} ${x.percent} %`) }), label: cut(live.loadTitle), ...(x.tone ? { tone: x.tone } : {}) })),
    ...(a.rich && live.numbers && (!a.meter || live.tone) ? [{ id: 'numbers', end: true, text: cut(live.numbers), label: t('rs.js.sm.numbers'), ...(live.tone ? { tone: live.tone } : {}) }] : []),
  ];
  // the numbers go first when the desk's title bar gets full; the owner wants to see them, so a narrow window shows the menus as signs
  const terminal = a.kind === 'ssh', full = (list) => a.rich && a.width && roomOf(list, terminal) > a.width;
  // a desk that can 'give' measures and folds by itself: it gets everything, with the order in which it goes
  if ((a.meter && a.give) || !full(tools)) return tools;
  // the load with its bars: the disk goes first, then the memory (both stand in the menu), then the words; the processor stays
  if (a.meter) {
    let list = tools;
    for (const id of ['load-disk', 'load-ram']) { list = list.filter((x) => x.id !== id); if (!full(list)) return list; }
    return list.map(({ text, ...x }) => (x.tray || (x.icon && !x.end) ? x : { text, ...x }));
  }
  const signs = tools.map(({ text, ...x }) => (x.icon && !x.end ? x : { text, ...x }));
  // still too narrow: the time of the line goes before the load of the machine; one that is lost says so
  return full(signs) && !live.tone ? signs.filter((x) => x.id !== 'numbers') : signs;
}
