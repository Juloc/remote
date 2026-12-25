/* =====================================================================
 * The session in the JulOS desk (DECISIONS 32): the thin part that talks to the desk through the base's helper (window.baseDesk, base Kit/dock.js) and leaves every decision to desk-feed.js.
 * Nothing happens until the desk answers the hello and says what it can take ('session': the taskbar shows the machine's programs; 'bar': our bar stands in the window's title bar).
 * Outside the desk, in a desk without these, or with an older base helper, the page keeps its own bar and taskbar (feature test: baseDesk.on and baseDesk.session).
 *
 *   const link = createDeskLink({ conn, name, t, kind, ui: () => the bands, act: (action, what) => ... })   (what: a window's id; launch: the agent's program id; pin: { app, on }; order: { apps })
 *   path, colour, label, pins: () => ids: what the group of the taskbar shows (base decision 969)
 *   sizing(on)              the person drags an edge of the window (true at the start, false at the end); a desk that cannot tell it never calls this
 *   link.connected()        a (re)connect: a new session id, the old one is forgotten first
 *   link.lost()             the link is down: every ask for a window is dropped from now on. A desk with groups keeps the session (only its mark, the same id until it ends); an older one forgets it
 *   link.windows(st)        the window bar's answer (agent-bar.js onState)
 *   link.tabs(tabs, front)  a terminal: its tabs are the programs of its group
 *   link.full(on)           this page alone fills the screen: the title bar is not there, so the bar stands here again
 *   link.relayout()         the bands were built again: they get the desk's modes again
 * ===================================================================== */
import { sessionId, deskWindows, deskGroup, tabWindows, feedSignature, acceptAsk, barTools, launchable } from './desk-feed.js';
import { groupWindows } from './remote-apps.js';

export function createDeskLink(o, win = window) {
  const d = win.baseDesk;
  const able = !!d && typeof d.on === 'function' && typeof d.session === 'function' && typeof d.hello === 'function';
  let can = [], n = 0, session = '', told = [], front = '', sig = '', barSig = '', state = 'off', groups = [], apps = new Map(), full = false, list = null, all = [], tabs = null;
  const has = (x) => can.includes(x);
  const apply = () => {
    const ui = o.ui();
    if (ui.setDeskFed) ui.setDeskFed(has('session') && !!session);
    if (ui.setInTitle) ui.setInTitle(has('bar') && !full);
  };
  const sendBar = () => {
    if (!has('bar') || typeof d.bar !== 'function') return;
    const rich = has('groups');
    const tools = barTools({ t: o.t, name: o.name, state, kind: o.kind, rich, tray: rich && has('tray'), meter: rich && has('meter'), give: rich && has('give'), mark: rich ? deskGroup({ colour: o.colour, label: o.label, terminal: o.kind === 'ssh' }).mark : null, live: rich ? o.ui().barState?.() : null, width: win.innerWidth || 0 });
    const s = JSON.stringify(tools);
    if (s === barSig) return;
    barSig = s; d.bar(tools);
  };
  const tell = () => {
    if (!has('session') || !session) return;
    const grouped = has('groups'), terminal = o.kind === 'ssh';
    list = grouped && terminal ? tabWindows(tabs && tabs.list, tabs && tabs.front) : deskWindows(groups);
    const more = grouped ? deskGroup({ path: o.path, colour: o.colour, label: o.label, terminal, groups: terminal ? [] : groups, apps: terminal ? [] : all }) : null;
    const s = feedSignature(session, o.name, list, more);
    if (s !== sig) {
      sig = s; told = list.windows.map((w) => w.id);
      if (more) d.session(session, o.name, list.windows, more.pins, { path: more.path, mark: more.mark, programs: more.programs }); else d.session(session, o.name, list.windows);
    }
    // the machine's own front window is the desk's front only while this window has the focus: a session in the background never takes the front from another
    if (list.front && list.front !== front && win.document.hasFocus() && typeof d.front === 'function') d.front(session, list.front);
    front = list.front;
  };
  const forget = () => {
    if (session && has('session') && typeof d.forget === 'function') d.forget(session);
    session = ''; told = []; front = ''; sig = ''; apps = new Map();
  };
  if (able) {
    d.on('hello', (m) => { can = Array.isArray(m && m.can) ? m.can.filter((x) => ['session', 'bar', 'groups', 'tray', 'meter', 'give'].includes(x)) : []; apply(); sendBar(); tell(); });
    d.on('remote', (m) => { const ok = acceptAsk(m, { session, windows: told, apps }); if (ok) o.act(ok.action, ok.action === 'launch' ? ok.app : ok.id ?? ok); });
    d.on('sizing', (m) => { if (o.sizing) o.sizing(!!(m && m.on)); });      // an edge of the window is dragged (base decision 1047): the picture holds still until it is let go
    d.on('blur', () => { const ui = o.ui(); if (ui.pop) ui.pop.close(); });      // the desk put another window in front: our menus under its title bar close
    d.on('tool', (m) => { if (m && typeof m.id === 'string' && Number.isFinite(m.x)) o.ui().openTool && o.ui().openTool(m.id, m.x); });
    d.hello();
  }
  return {
    get session() { return session; },
    connected() { if (!(session && has('groups'))) { forget(); session = sessionId(o.conn, ++n) || ''; } state = 'ok'; if (able) { apply(); sendBar(); tell(); } },
    lost() {
      const keep = able && has('groups');
      if (!keep) { if (able) forget(); else session = ''; }
      state = 'warn'; groups = []; all = []; apps = new Map();
      if (able) { apply(); sendBar(); if (keep) tell(); }
    },
    ended() { if (able) forget(); else session = ''; state = 'off'; if (able) { apply(); sendBar(); } },
    windows(st) { groups = st && st.available ? groupWindows(st.windows, st.apps, has('groups') && o.pins ? o.pins() : [], groups.map((g) => g.key)) : []; all = st && st.available && Array.isArray(st.apps) ? st.apps : []; apps = st && st.available ? launchable(groups, st.apps) : new Map(); if (able) { sendBar(); tell(); } },
    tabs(list, front) { tabs = { list, front }; if (able) tell(); },
    /** The numbers, the keys or a transfer changed: asked every second by the bar, told only when something is different. */
    refresh() { if (able && has('groups')) sendBar(); },
    relayout() { if (able) apply(); },
    full(on) { full = !!on; if (able) apply(); },
  };
}
