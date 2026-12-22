/* =====================================================================
 * What a session tells the JulOS desk (DECISIONS 32, the owner's reference of 18 Dec, his decision of 22 Dec "one remote icon, one bar"): its name, the programs of the machine and
 * which one is in front, so the taskbar's remote group shows them; and what the desk may ask back (activate, minimise, close a window). Computing only, no DOM, no message
 * (tests/frontend/session/desk-feed.test.mjs). desk-link.js sends it through the base's helper (window.baseDesk) once the desk said it can take it.
 *
 * Binding (no action on the wrong machine): every (re)connect of a page gets a new session id "<connection>.<n>"; the desk names the session and the window of the row a person used,
 * and an ask is taken only when its session is the current one AND its window is in the window list the agent gave last. Anything else (an old menu after a reconnect, a window that
 * closed, a session of another window, a made-up id) is dropped.
 * ===================================================================== */

/** The shape of every id the desk takes (session, window, program). */
export const ID_RE = /^[A-Za-z0-9._:-]{1,64}$/;
export const MAX_WINDOWS = 64;
export const MAX_TEXT = 120;
export const ACTIONS = ['activate', 'minimise', 'close', 'launch'];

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

/** A signature of what the desk was told, so the same list is not sent again every 2 s. */
export function feedSignature(session, name, list) {
  return JSON.stringify([session, name, list.windows, list.front]);
}

/**
 * What the desk asks, or null (drop it): { action, id } when the ask is for the current session and a window of the list the desk was told last; { action: 'launch', app } for a program the agent named.
 * @param ask      { action, session, id } as the desk sent it
 * @param current  { session: the current session id or '' while not connected, windows: the ids of the list told last, apps: launchable() of the last answer }
 */
export function acceptAsk(ask, current) {
  if (!ask || typeof ask !== 'object' || !current || !current.session) return null;
  if (!ACTIONS.includes(ask.action) || ask.session !== current.session) return null;
  if (ask.action === 'launch') {
    const app = typeof ask.app === 'string' && ID_RE.test(ask.app) && current.apps ? current.apps.get(ask.app) : undefined;
    return app ? { action: 'launch', app } : null;
  }
  if (typeof ask.id !== 'string' || !ID_RE.test(ask.id) || !current.windows.includes(ask.id)) return null;
  return { action: ask.action, id: ask.id };
}

/**
 * The tools of the bar as the desk draws them in the title bar (base.desk.bar): plain data, fixed icon names, text only. The order is the owner's reference: the session pill (dot, name, arrow),
 * then "Fenster N" (only with an agent), "Tasten", "Ansicht", the clipboard, the files (a terminal), the vault (when there is one), the sound (only RDP) and more.
 * @param a { t, name, state: 'ok'|'warn'|'off', windows: number|null (null: no agent), sound: boolean, files?: boolean, vault?: boolean }
 */
export function barTools(a) {
  const t = a.t;
  return [
    { id: 'session', pill: true, dot: ['ok', 'warn', 'off'].includes(a.state) ? a.state : 'off', text: cut(a.name || ''), label: cut(t('rs.js.sessions') + ': ' + (a.name || '')), chevron: true },
    ...(Number.isInteger(a.windows) ? [{ id: 'windows', icon: 'grid', text: t('rs.js.m_windows'), count: Math.max(0, Math.min(999, a.windows)), label: t('rs.js.m_windows') }] : []),
    { id: 'keys', icon: 'keyboard', text: t('rs.js.keys'), label: t('rs.js.keys') },
    { id: 'view', icon: 'monitor', text: t('rs.js.view'), label: t('rs.js.view'), chevron: true },
    { id: 'clip', icon: 'clipboard', label: t('rs.js.clipboard') },
    ...(a.files ? [{ id: 'files', icon: 'folder', label: t('rs.js.files') }] : []),
    ...(a.vault ? [{ id: 'vault', icon: 'key', label: t('rs.js.vault') }] : []),
    ...(a.sound ? [{ id: 'sound', icon: 'volume', label: t('rs.js.sound') }] : []),
    { id: 'more', icon: 'more', label: t('rs.js.more') },
  ];
}
