/* =====================================================================
 * The machine's agent behind both session pages (docs/PLAN-SESSION-UI.md, "Version 2"): the window bar (the taskbar of a computer, the chips of a phone) and the load poll (the three bars of the info line).
 * A connection that has a machine with an agent gets both, the pinned programs of the person (bar-pins.js, a computer only), whether it is a picture or a terminal; without an agent nothing shows. Written once, used by SessionPage.js and TerminalPage.js.
 * ===================================================================== */
import { door } from './session-core.js';
import { WindowBar } from './winbar.js';
import { SysPoll } from './sysinfo.js';
import { groupWindows, clickAction, appChoices } from './remote-apps.js';
import { addProgramSearch, SEARCH_FROM } from './program-button.js';
import { createBarPins } from './bar-pins.js';
import { t } from './i18n.js';

/**
 * @param {object} o  { spec, phone: () => boolean (the layout now: it can change), connected: () => boolean, info, ui: () => the bands (renderWindows, showWindows), onState?: (state) => void (after every answer of the window bar) }
 * @returns {{ wb, sys, taskbar, start(): void, stop(): void }}  start() asks for the agent once the session is connected (only when the connection has a machine); stop() ends both polls and empties the taskbar.
 */
export function createAgentBar(o) {
  const { spec, info } = o;
  let winPrev = [];       // the order of the programs of the taskbar
  const agent = async (op, extra) => {
    const r = await door('POST', '/api/remote/agent', { connection: spec.id, op, ...extra });
    if (!r.ok || !r.data) return null;
    let body = null; try { body = r.data.body ? JSON.parse(r.data.body) : null; } catch { /* no body */ }
    return { available: !!r.data.available, body };
  };
  const wb = new WindowBar({ call: agent, connected: o.connected, visible: () => !document.hidden, onChange: (st) => { changed(st); if (st.available) know(st); } });
  const changed = (st) => { render(st); if (o.onState) o.onState(st); };
  const pins = createBarPins({ request: door, connection: spec.id, onChange: () => { if (wb.state.available) changed(wb.state); } });
  /** The pins, and the program list (names and icons, also of a pinned program that does not run): read once the agent answers; a failed read is tried again half a minute later. */
  let asked = 0;
  const know = (st) => {
    if ((st.apps && pins.loaded) || Date.now() - asked < 30000) return;
    asked = Date.now();
    pins.load();
    if (!st.apps) wb.loadApps().then(() => { if (wb.state.apps && wb.state.available) changed(wb.state); });
  };
  // the load is asked by itself: a server has an agent without windows, or none and an open terminal
  const sys = new SysPoll({ call: async () => { const r = await door('POST', '/api/remote/load', { connection: spec.id }); return r.ok ? r.data : null; }, connected: o.connected, visible: () => !document.hidden, onData: (load) => { info.setLoad(load); o.ui().paintLoad?.(); } });
  const winCall = async (op, extra) => { await agent(op, extra); setTimeout(() => wb.poll(), 400); };
  const winCalls = async (op, windows) => { await Promise.all(windows.map((w) => agent(op, { id: String(w.id) }))); setTimeout(() => wb.poll(), 400); };
  /** The programs for a list of the bars; the bar draws it right after this answers, so the search field of a long one is added a moment later. */
  const loadApps = async () => {
    const apps = await wb.loadApps(), choices = appChoices(apps);
    if (choices.length > SEARCH_FROM) setTimeout(() => addProgramSearch(document, choices.map((c) => c.label), { search: t('rs.js.wb_search'), none: t('rs.js.wb_none') }, !o.phone()), 0);
    return apps;
  };
  const maxOf = () => (wb.state.mode === 'apps' ? { maximize: true } : {});
  function render(st) {
    if (!st.available) return o.ui().renderWindows([], st);
    const groups = groupWindows(st.windows, st.apps, pins.ids, winPrev); winPrev = groups.map((g) => g.key);
    o.ui().renderWindows(groups, st);
  }
  const taskbar = {
    loadApps, launch: (app) => winCall('launch', { app }), setMode: (mode) => winCall('mode', { mode }),
    activate: (w) => winCall('activate', { id: String(w.id), ...maxOf() }), close: (w) => winCall('close', { id: String(w.id) }), minimise: (w) => winCall('minimize', { id: String(w.id) }),
    closeAll: (windows) => winCalls('close', windows), minimiseAll: (windows) => winCalls('minimize', windows),
    togglePin: (app) => pins.toggle(app), pinned: () => pins.ids, orderPins: (apps) => pins.order(apps), movePin: (app, to) => pins.move(app, to),
    /** What the desk's taskbar asks (desk-link.js) about the programs of this machine. */
    fromDesk(action, what) {
      if (action === 'launch') return taskbar.launch(what);
      if (action === 'order') return pins.order(what.apps);
      if (action === 'pin') return pins.ids.includes(what.app) === what.on ? undefined : pins.toggle(what.app);
      const w = { id: Number(what) };
      return action === 'activate' ? taskbar.activate(w) : action === 'minimise' ? taskbar.minimise(w) : action === 'close' ? taskbar.close(w) : undefined;
    },
    /** A tap on an icon does what a click in the old dock did: start, bring to the front, minimize, or list the windows (a computer lists them itself, bar-programs.js). */
    click(g) {
      const w = g.windows[0];
      switch (clickAction(g)) {
        case 'launch': if (g.appId) winCall('launch', { app: g.appId }); break;
        case 'activate': winCall('activate', { id: String(w.id), ...maxOf() }); break;
        case 'minimize': winCall('minimize', { id: String(w.id) }); break;
        default: if (o.phone()) o.ui().showWindows(g);
      }
    },
  };
  return {
    wb, sys, taskbar,
    /** The bands were built again (other layout): draws what the window bar knows into the new ones. */
    redraw() { render(wb.state); },
    start() { sys.start(); if (spec.machine) wb.start(); },
    stop() { wb.stop(); sys.stop(); o.ui().renderWindows([], { available: false }); },
  };
}
