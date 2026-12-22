/* =====================================================================
 * The session in the JulOS desk (DECISIONS 32): the thin part that talks to the desk through the base's helper (window.baseDesk, base Kit/dock.js) and leaves every decision to desk-feed.js.
 * Nothing happens until the desk answers the hello and says what it can take ('session': the taskbar shows the machine's programs; 'bar': our bar stands in the window's title bar).
 * Outside the desk, in a desk without these, or with an older base helper, the page keeps its own bar and taskbar (feature test: baseDesk.on and baseDesk.session).
 *
 *   const link = createDeskLink({ conn, name, t, kind, ui: () => the bands, act: (action, id) => ... })
 *   link.connected()        a (re)connect: a new session id, the old one is forgotten first
 *   link.lost()             the link is down: the session is forgotten, every ask for it is dropped from now on
 *   link.windows(st)        the window bar's answer (agent-bar.js onState)
 *   link.relayout()         the bands were built again: they get the desk's modes again
 * ===================================================================== */
import { sessionId, deskWindows, feedSignature, acceptAsk, barTools } from './desk-feed.js';
import { groupWindows } from './remote-apps.js';

export function createDeskLink(o, win = window) {
  const d = win.baseDesk;
  const able = !!d && typeof d.on === 'function' && typeof d.session === 'function' && typeof d.hello === 'function';
  let can = [], n = 0, session = '', told = [], front = '', sig = '', barSig = '', state = 'off', count = null, groups = [];
  const has = (x) => can.includes(x);
  const apply = () => {
    const ui = o.ui();
    if (ui.setDeskFed) ui.setDeskFed(has('session') && !!session);
    if (ui.setInTitle) ui.setInTitle(has('bar'));
  };
  const sendBar = () => {
    if (!has('bar') || typeof d.bar !== 'function') return;
    const tools = barTools({ t: o.t, name: o.name, state, windows: count, sound: o.kind === 'rdp' });
    const s = JSON.stringify(tools);
    if (s === barSig) return;
    barSig = s; d.bar(tools);
  };
  const tell = () => {
    if (!has('session') || !session) return;
    const list = deskWindows(groups);
    const s = feedSignature(session, o.name, list);
    if (s !== sig) { sig = s; d.session(session, o.name, list.windows); told = list.windows.map((w) => w.id); }
    // the machine's own front window is the desk's front only while this window has the focus: a session in the background never takes the front from another
    if (list.front && list.front !== front && win.document.hasFocus() && typeof d.front === 'function') d.front(session, list.front);
    front = list.front;
  };
  const forget = () => {
    if (session && has('session') && typeof d.forget === 'function') d.forget(session);
    session = ''; told = []; front = ''; sig = '';
  };
  if (able) {
    d.on('hello', (m) => { can = Array.isArray(m && m.can) ? m.can.filter((x) => x === 'session' || x === 'bar') : []; apply(); sendBar(); tell(); });
    d.on('remote', (m) => { const ok = acceptAsk(m, { session, windows: told }); if (ok) o.act(ok.action, ok.id); });
    d.on('tool', (m) => { if (m && typeof m.id === 'string' && Number.isFinite(m.x)) o.ui().openTool && o.ui().openTool(m.id, m.x); });
    d.hello();
  }
  return {
    get session() { return session; },
    connected() { forget(); session = sessionId(o.conn, ++n) || ''; state = 'ok'; if (able) { apply(); sendBar(); tell(); } },
    lost() { if (able) forget(); else session = ''; state = 'warn'; groups = []; count = null; if (able) { apply(); sendBar(); } },
    ended() { if (able) forget(); else session = ''; state = 'off'; if (able) { apply(); sendBar(); } },
    windows(st) { groups = st && st.available ? groupWindows(st.windows, st.apps, []) : []; count = st && st.available ? deskWindows(groups).windows.length : null; if (able) { sendBar(); tell(); } },
    relayout() { if (able) apply(); },
  };
}
