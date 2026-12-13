/* =====================================================================
 * What the menus of the PC top band hold (decision 22), as plain item descriptions without a DOM (tests/frontend/session/pc-menus.test.mjs); pc-bars.js draws them. One item is
 *   { label, run, icon?, checked?, disabled?, danger?, trail? }        a row
 *   { label, value, choice: { title, items } }                           a row with its value; a tap lists the choices (the first row leads back), a choice closes the menu
 *   { label, lazy: async () => items }                                   the same, the choices are fetched when it is tapped (the programs of the machine)
 *   { head } | { sep }                                                   a label / a line
 *   { zoom: { percent, fixed, presets, stepsDisabled, step, set } }      the zoom row: - % +, then the presets
 * "Setting rows" ({ id, kind: 'switch'|'choice', label, on/toggle | value/items }) are the ones the session page offers (sound, volume, mic, speed over looks, resolution, frame rate); the phone sheet uses them too.
 * ===================================================================== */
import { zoomState } from './session-parts.js';
import { appChoices } from './remote-apps.js';

/** A setting row of the page as the item of a menu. */
export function rowItem(r, t) {
  if (r.kind === 'switch') return { label: r.label, switch: true, checked: !!r.on(), trail: t(r.on() ? 'rs.js.set_on' : 'rs.js.set_off'), disabled: !!r.disabled, run: r.toggle };
  return { label: r.label, value: r.value, disabled: !!r.disabled, choice: { title: r.label, items: r.items } };
}

/** The rows of the page with these ids, in the order of the ids (a row the kind does not have is left out). */
export const pick = (rows, ids) => ids.map((id) => rows.find((r) => r.id === id)).filter(Boolean);

/** The rows for tabs and panes of a terminal (the computer's View menu): new tab, split right/down, close the pane (or the tab when it is the only pane of it). l: { canAdd(), canSplit(), add(), split(dir), count(), panes(), closePane(), closeTab() } */
export function layoutItems(l, t) {
  return [
    { sep: true },
    { label: t('rs.js.tab_new'), icon: 'plus', disabled: !l.canAdd(), run: l.add },
    { label: t('rs.js.pane_right'), disabled: !l.canSplit(), run: () => l.split('right') },
    { label: t('rs.js.pane_down'), disabled: !l.canSplit(), run: () => l.split('down') },
    ...(l.files ? [{ label: t('rs.js.files_open'), icon: 'folder', run: l.files }] : []),
    ...(l.count() > 1 || l.panes() > 1 ? [{ label: l.panes() > 1 ? t('rs.js.pane_close') : t('rs.js.tab_close'), icon: 'x', run: l.panes() > 1 ? l.closePane : l.closeTab }] : []),
  ];
}

/**
 * The View menu. A picture: the zoom row (greyed with a fixed resolution), "Fit to window", the resolution, the frame rate, speed over looks and the performance line. A terminal: the font and the search.
 * a: { kind, t, zoom: { percent, fixed, step(dir), set(pct), fit }, rows: setting rows, perf: { on, toggle }, font: { smaller, larger, reset, search } }
 */
export function viewItems(a) {
  const t = a.t;
  if (a.kind === 'ssh') {
    return [
      ...(a.edit ? [
        { label: t('rs.js.copy'), icon: 'copy', disabled: !a.edit.has(), run: a.edit.copy },
        { label: t('rs.js.paste'), icon: 'clip', run: a.edit.paste },
        { sep: true },
      ] : []),
      { label: t('rs.js.font_smaller'), icon: 'zoom-out', run: a.font.smaller },
      { label: t('rs.js.font_larger'), icon: 'zoom-in', run: a.font.larger },
      { label: t('rs.js.font_reset'), icon: 'refresh', run: a.font.reset },
      { sep: true },
      { label: t('rs.js.search'), icon: 'search', run: a.font.search },
      ...(a.layout ? layoutItems(a.layout, t) : []),
    ];
  }
  const z = zoomState({ percent: a.zoom.percent, fixed: a.zoom.fixed });
  return [
    { zoom: { ...z, step: a.zoom.step, set: a.zoom.set } },
    { label: t('rs.js.zoom_fit'), icon: 'monitor', run: a.zoom.fit, disabled: z.fixed },
    { sep: true },
    ...pick(a.rows, ['resolution', 'frameRate', 'performance']).map((r) => rowItem(r, t)),
    { label: t('rs.js.perf_line'), switch: true, checked: !!a.perf.on(), trail: t(a.perf.on() ? 'rs.js.set_on' : 'rs.js.set_off'), run: a.perf.toggle },
  ];
}

/** The Sound menu (RDP): sound on/off, volume, and the microphone only when the engine can send it (a.rows has the row "mic"). */
export function soundItems(a) {
  return pick(a.rows, ['sound', 'volume', 'mic']).map((r) => rowItem(r, a.t));
}

/** The Combos menu: the saved combinations (a tap sends it), then New, Edit (the combinations to choose from) and Reset. a: { t, combos: [{ def, ri, i }], label(def), press(def), add(), edit(ri, i), reset() } */
export function comboMenuItems(a) {
  const t = a.t;
  return [
    ...(a.combos.length ? a.combos.map(({ def }) => ({ label: a.label(def), run: () => a.press(def) })) : [{ label: t('rs.js.no_combos'), disabled: true, run: () => {} }]),
    { sep: true },
    { label: t('rs.js.combo_new'), icon: 'plus', run: a.add },
    ...(a.combos.length ? [{ label: t('rs.js.combo_edit'), icon: 'edit', choice: { title: t('rs.js.combo_edit'), items: a.combos.map(({ def, ri, i }) => ({ label: a.label(def), run: () => a.edit(ri, i) })) } }] : []),
    { label: t('rs.js.combo_reset'), icon: 'refresh', run: a.reset },
  ];
}

/** The Windows menu (needs an agent): the mode, "Start a program" (the list comes when asked), then the open windows. a: { t, state: { available, mode, windows }, setMode(m), loadApps(), launch(id), activate(w) } */
export function windowsItems(a) {
  const t = a.t, s = a.state;
  if (!s || !s.available) return [{ label: t('rs.js.win_no_agent'), disabled: true, run: () => {} }];
  const apps = s.mode === 'apps';
  return [
    { label: apps ? t('rs.js.win_mode_desktop') : t('rs.js.win_mode_apps'), icon: apps ? 'monitor' : 'app', run: () => a.setMode(apps ? 'desktop' : 'apps') },
    { label: t('rs.js.wb_add'), icon: 'plus', lazy: async () => {
      const list = appChoices(await a.loadApps());
      return list.length ? list.map((p) => ({ label: p.label, run: () => a.launch(p.id) })) : [{ label: t('rs.js.wb_none'), disabled: true, run: () => {} }];
    } },
    { sep: true },
    { head: s.windows.length ? t('rs.js.win_open') : t('rs.js.win_none') },
    ...s.windows.slice(0, 20).map((w) => ({ label: String(w.title || w.app || '?').slice(0, 60), checked: !!w.active, trail: w.minimized ? t('rs.js.win_min') : undefined, run: () => a.activate(w) })),
  ];
}
