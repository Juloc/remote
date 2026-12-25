/* =====================================================================
 * What the entries of the shared list (session-actions.js) do on a PC: each id of a menu gets its handler from what the session page offers (a). A function the page does not offer has no handler, so its entry is not shown.
 * See pc-menu.js for the shape of a handler. Texts only as textContent (SEC-05).
 * ===================================================================== */
import { el } from './session-core.js';
import { sign } from './session-signs.js';
import { row, button, iconButton } from './pc-menu.js';
import { HOLD_KEYS } from './session-actions.js';
import { actionItems } from './action-list.js';
import { appChoices } from './remote-apps.js';
import { ZOOM_PRESETS } from './session-parts.js';
import { RESOLUTIONS } from './session-settings.js';
import { QUALITIES } from './perf.js';

const resName = (v) => v.replace('x', ' × ');

/** b: what the bar itself offers: numbersMode(), setNumbers(v), sample(), panel(id), redraw() */
/** The rates to choose from, in the order of the plan; the quickest answer (fewer colours) stands there only while it is chosen. */
export const rates = (now) => ['auto', '30', '60', 'eco', 'fast'].filter((id) => id !== 'fast' || now === 'fast').map((id) => QUALITIES.find((q) => q.id === id));

/** The person's notes of this connection, as they typed them. */
export const notesText = (text) => { const n = el('div', 'mnote', text); return n; };

export function barHandlers(a, b) {
  const t = a.t, terminal = a.kind === 'ssh';
  const windows = () => (a.windows ? a.windows.state() : null);
  const agent = () => !!windows()?.available;
  const h = {};

  /* ---------- Connection ---------- */
  h.numbers = { sample: b.sample };
  h.numbersMode = { value: b.numbersMode, set: b.setNumbers };
  h.reconnect = { run: () => a.reconnect() };
  if (a.extra && !terminal) h.extra = { run: () => a.extra() };
  if (a.elsewhere) h.onPhone = { run: () => a.elsewhere() };
  if (a.notes) h.notes = { page: () => [notesText(a.notes)] };
  h.programs = {
    can: agent, page: (ctx) => {
      const s = windows(), out = [];
      for (const w of s.windows.slice(0, 20)) out.push(row('monitor', String(w.title || w.app || '?').slice(0, 60), () => { ctx.done(); a.windows.activate(w); }, { value: w.minimized ? t('rs.js.win_min') : '' }));
      const start = row('plus', t('rs.js.wb_add'), async () => {
        const list = appChoices(await a.windows.loadApps());
        start.replaceWith(...(list.length ? list.map((p) => row('play', p.label, () => { ctx.done(); a.windows.launch(p.id); })) : [el('div', 'mout', t('rs.js.wb_none'))]));
      });
      return [...out, out.length ? el('hr') : null, start];
    },
  };
  if (a.vault) h.password = { run: () => b.panel('vault') };
  if (a.editConnection) h.edit = { run: () => a.editConnection() };
  if (a.diag) h.diag = { page: (ctx) => [row('clip', t('rs.js.diag_clip'), () => { ctx.done(); a.diag.clip(); })] };
  h.disconnect = { run: () => (a.disconnect || a.leave)() };          // a terminal's "Trennen" ends its shell, a picture's leaves it
  h.logout = { run: () => a.end() };

  /* ---------- Keys ---------- */
  const rows = a.rows;
  const press = (chord) => rows.run({ type: 'chord', value: chord });
  h.grid = terminal ? { press, items: [['esc', 'esc', 'Esc'], ['tab', 'tab', 'Tab'], ['ctrlc', 'ctrl+c', t('rs.js.sm.k_ctrl') + '+C'], ['ctrld', 'ctrl+d', t('rs.js.sm.k_ctrl') + '+D']] } : { press };
  h.fkeys = { press };
  h.hold = { items: terminal ? HOLD_KEYS.filter(([m]) => m !== 'super') : HOLD_KEYS, state: (m) => rows.sticky.get(m), press: (m) => rows.run({ type: 'mod', value: m }) };
  const combos = () => rows.combos().map(({ def, ri, i }) => ({ id: ri + ':' + i, label: rows.labelOf(def), def, ri, i }));
  const changed = () => { rows.save(); rows.paint(); };
  h.own = {
    can: () => combos().length > 0,
    list: combos,
    press: (id) => { const k = combos().find((x) => x.id === id); if (k) rows.run(k.def); },
    remove: (id) => { const k = combos().find((x) => x.id === id); if (!k) return; rows.rows[k.ri].items.splice(k.i, 1); changed(); },
    // the combinations take the places they had, in the new order; what stands between them stays
    order: (ids) => {
      const old = combos(), byId = new Map(old.map((x) => [x.id, x.def]));
      old.forEach((slot, n) => { rows.rows[slot.ri].items[slot.i] = byId.get(ids[n]) || slot.def; });
      changed();
    },
  };
  h.combo = { run: () => rows.newCombo() };
  h.texts = {
    page: (ctx) => {
      const list = actionItems(rows.rows, { kind: rows.o.kind, connId: rows.o.connId });
      return [
        ...list.map(({ def, ri, i }) => {
          const line = el('div', 'mo'), go = button('grow', rows.labelOf(def), () => { ctx.done(); rows.run(def); });
          line.append(go, iconButton('edit', t('rs.js.act_edit'), () => { ctx.done(); rows.edit(ri, i); }));
          return line;
        }),
        row('plus', t('rs.js.act_new'), () => { ctx.done(); rows.newCombo(); }),
        row('refresh', t('rs.js.combo_reset'), () => { ctx.done(); rows.resetAll(); }),
      ];
    },
  };
  if (a.keyOuts) h.outs = {
    page: (ctx) => {
      const ways = el('div', 'mout');
      ways.append(el('span', '', t('rs.js.sm.free')), el('kbd', '', t('rs.js.out_combo')), el('kbd', '', t('rs.js.out_right')), el('kbd', '', t('rs.js.sm.mouse_top')));
      return [...a.keyOuts().map((r) => row(null, r.label, () => { r.toggle(); ctx.again(); }, { sw: true, on: r.on() })), ways];
    },
  };

  /* ---------- Screen ---------- */
  const p = a.picture;
  if (p) {
    h.zoom = { percent: p.zoom.percent, step: p.zoom.step, off: p.zoom.fixed };
    h.zoomSteps = { items: () => ZOOM_PRESETS.map((v) => [v, v + ' %']), value: () => (p.zoom.fixed() ? null : ZOOM_PRESETS.find((v) => Math.abs(p.zoom.percent() - v) <= 3)), set: p.zoom.set, off: p.zoom.fixed };
    h.resolution = { value: () => (p.resolution() ? 'fixed' : 'window'), set: (v) => p.setResolution(v === 'fixed' ? '1920x1080' : '') };
    h.fixedSizes = { can: () => !!p.resolution(), items: () => RESOLUTIONS.filter(Boolean).map((v) => [v, resName(v)]), value: p.resolution, set: p.setResolution };
    if (p.performance) h.picture = { value: () => (p.performance() ? 'fast' : 'sharp'), set: (v) => { if ((v === 'fast') !== !!p.performance()) return p.setPerformance(v === 'fast'); } };
    const short = { auto: 'Auto', 60: '60', 30: '30', eco: t('rs.js.sm.eco'), fast: t('rs.js.sm.fast') };
    h.fps = { items: rates(p.quality()).map((q) => [q.id, short[q.id] || q.label]), value: p.quality, set: p.setQuality };
    h.show = { can: agent, value: () => (windows()?.mode === 'apps' ? 'apps' : 'desktop'), set: (v) => a.windows.setMode(v) };
    if (p.popOut) h.popout = { can: () => !a.own && !a.inDesk, run: () => p.popOut() };
    if (a.own) h.pinback = { run: () => p.pinBack() };
    h.perfLine = { on: p.perf.on, toggle: p.perf.toggle };
    if (p.redraw) h.redraw = { run: () => p.redraw() };
  }
  h.fullscreen = { run: () => a.fullscreen() };

  /* ---------- Terminal ---------- */
  if (terminal && a.font) {
    const l = a.layout;
    h.search = { run: () => a.font.search() };
    h.font = { size: a.font.size, step: (d) => (d < 0 ? a.font.smaller() : a.font.larger()) };
    h.newTab = { can: () => !!l && l.canAdd(), run: () => l.add() };
    h.splitRight = { can: () => !!l && l.canSplit(), run: () => l.split('right') };
    h.splitDown = { can: () => !!l && l.canSplit(), run: () => l.split('down') };
    h.closePane = { can: () => !!l && (l.count() > 1 || l.panes() > 1), run: () => (l.panes() > 1 ? l.closePane() : l.closeTab()) };
    h.copy = { off: () => !a.edit.has(), run: () => a.edit.copy() };
    h.paste = { run: () => a.edit.paste() };
    h.openUrl = { run: () => a.openUrl() };
    h.programs = { can: agent, page: h.programs.page };
  }

  /* ---------- Sound ---------- */
  const s = a.sound;
  if (s && s.toggle) {
    h.sound = { on: s.on, toggle: s.toggle, sign: () => (s.on() ? 'vol' : 'voloff') };
    h.volume = { value: s.volume, set: s.setVolume, step: 25 };
    h.mic = { can: s.micCan, on: s.micOn, toggle: s.toggleMic };
    h.micLevel = { can: s.micOn, value: s.micLevel };
    if (a.diag) h.diagSound = { run: () => a.diag.audio() };
  }

  /* ---------- Files of a desktop: what is on the way, and sending (a terminal has the files panel instead) ---------- */
  if (a.send) {
    h.transfers = { can: () => a.transfer().length > 0, list: a.transfer };
    h.sendFile = { run: () => a.send.files() };
    h.sendFolder = { run: () => a.send.folder() };
  }
  return h;
}
