/* =====================================================================
 * The machine's agent behind both session pages (docs/PLAN-SESSION-UI.md, "Version 2"): the window bar (the taskbar of a computer, the chips of a phone) and the load poll (the three bars of the info line).
 * A connection that has a machine with an agent gets both, whether it is a picture or a terminal; without an agent nothing shows. Written once, used by SessionPage.js and TerminalPage.js.
 * ===================================================================== */
import { door } from './session-core.js';
import { WindowBar } from './winbar.js';
import { SysPoll } from './sysinfo.js';
import { groupWindows, clickAction, appChoices } from './remote-apps.js';
import { addProgramSearch, SEARCH_FROM } from './program-button.js';
import { t } from './i18n.js';

/**
 * @param {object} o  { spec, phone: () => boolean (the layout now: it can change), connected: () => boolean, info, ui: () => the bands (renderWindows, showWindows, showList), onState?: (state) => void (after every answer of the window bar) }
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
  const wb = new WindowBar({ call: agent, connected: o.connected, visible: () => !document.hidden, onChange: (st) => { render(st); if (o.onState) o.onState(st); sysSync(st); } });
  const sys = new SysPoll({ call: agent, connected: o.connected, visible: () => !document.hidden, onData: (loads) => info.setLoad(loads) });
  const sysSync = (st) => { if (st.available) sys.start(); else sys.stop(); };
  const winCall = async (op, extra) => { await agent(op, extra); setTimeout(() => wb.poll(), 400); };
  /** The programs for a list of the bars; the bar draws it right after this answers, so the search field of a long one is added a moment later. */
  const loadApps = async () => {
    const apps = await wb.loadApps(), choices = appChoices(apps);
    if (choices.length > SEARCH_FROM) setTimeout(() => addProgramSearch(document, choices.map((c) => c.label), { search: t('rs.js.wb_search'), none: t('rs.js.wb_none') }, !o.phone()), 0);
    return apps;
  };
  const maxOf = () => (wb.state.mode === 'apps' ? { maximize: true } : {});
  function render(st) {
    if (!st.available) return o.ui().renderWindows([], st);
    const groups = groupWindows(st.windows, st.apps, [], winPrev); winPrev = groups.map((g) => g.key);
    o.ui().renderWindows(groups, st);
  }
  const taskbar = {
    loadApps, launch: (app) => winCall('launch', { app }), setMode: (mode) => winCall('mode', { mode }),
    activate: (w) => winCall('activate', { id: String(w.id), ...maxOf() }), close: (w) => winCall('close', { id: String(w.id) }), minimise: (w) => winCall('minimize', { id: String(w.id) }),
    /** A tap on an icon does what a click in the old dock did: start, bring to the front, minimize, or list the windows. */
    click(g, anchor) {
      const w = g.windows[0], ui = o.ui();
      switch (clickAction(g)) {
        case 'launch': if (g.appId) winCall('launch', { app: g.appId }); break;
        case 'activate': winCall('activate', { id: String(w.id), ...maxOf() }); break;
        case 'minimize': winCall('minimize', { id: String(w.id) }); break;
        default:
          if (o.phone()) ui.showWindows(g);
          else ui.showList(anchor, anchor.querySelector('.tbtn'), g.windows.map((x) => ({ label: (x.title || g.name).slice(0, 60), checked: x.active, run: () => winCall('activate', { id: String(x.id), ...maxOf() }) })));
      }
    },
  };
  return {
    wb, sys, taskbar,
    /** The bands were built again (other layout): draws what the window bar knows into the new ones. */
    redraw() { render(wb.state); },
    start() { if (spec.machine) wb.start(); },
    stop() { wb.stop(); sys.stop(); o.ui().renderWindows([], { available: false }); },
  };
}
