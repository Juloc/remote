/* =====================================================================
 * The decisions of the program bar (docs/GAPS-0.37.md row 24): what a program's button says it is, what its menu holds, what the middle button does and
 * where a dragged pin lands. Computing only, no DOM (tests/frontend/session/bar-logic.test.mjs). bar-programs.js draws, bar-pins.js keeps the pins.
 * A "program" is a group of remote-apps.js groupWindows: { key, appId?, name, windows: [{ id, title, active, minimized }], pinned, running }.
 * ===================================================================== */

/** At most this many pinned programs per connection (the server checks the same, ProgramPinServices.cs). */
export const MAX_BAR_PINS = 20;

const windowsOf = (g) => (g && Array.isArray(g.windows) ? g.windows : []);

/** 'front' (its window is in front), 'minimised' (all its windows are), 'running', or 'idle' (pinned, not running). */
export function stateOf(g) {
  const ws = windowsOf(g);
  if (!ws.length) return 'idle';
  if (ws.every((w) => w.minimized)) return 'minimised';
  return ws.some((w) => w.active && !w.minimized) ? 'front' : 'running';
}

/** The words of a button for a screen reader: the name, what it is, the number of windows and whether it is pinned. */
export function labelOf(g, t) {
  const ws = windowsOf(g);
  return [String((g && g.name) || '').slice(0, 80), t('rs.js.bar_' + stateOf(g)), ...(ws.length > 1 ? [t('rs.js.bar_windows', { n: ws.length })] : []), ...(g && g.pinned ? [t('rs.js.bar_pinned')] : [])].filter(Boolean).join(', ');
}

/** The window "bring to front" takes: the active one, else the first that is not minimised, else the first; null without windows. */
export function frontWindow(g) {
  const ws = windowsOf(g);
  return ws.find((w) => w.active && !w.minimized) || ws.find((w) => !w.minimized) || ws[0] || null;
}

/** What the middle button does: 'close' (one window), 'list' (several: the person picks), 'none' (not running). */
export function middleAction(g) {
  const n = windowsOf(g).length;
  return n === 0 ? 'none' : n === 1 ? 'close' : 'list';
}

/**
 * The rows of a program's menu (right click, the menu key): [{ id, disabled? }], id one of front, minimise, new, start, pin, unpin, left, right, close, closeAll, or sep.
 * order = the keys of the pinned programs as the bar shows them; full = no room for another pin. A program the agent does not name (no appId) can be neither started nor pinned.
 */
export function menuFor(g, { order = [], full = false } = {}) {
  const ws = windowsOf(g), rows = [];
  if (ws.length) {
    rows.push({ id: 'front' });
    rows.push({ id: 'minimise', disabled: ws.every((w) => w.minimized) });
  }
  if (g && g.appId) {
    rows.push({ id: ws.length ? 'new' : 'start' });
    rows.push(g.pinned ? { id: 'unpin' } : { id: 'pin', disabled: full });
    if (g.pinned && order.length > 1) {
      const at = order.indexOf(g.key);
      rows.push({ id: 'left', disabled: at <= 0 }, { id: 'right', disabled: at < 0 || at >= order.length - 1 });
    }
  }
  if (ws.length) rows.push({ id: 'sep' }, { id: ws.length > 1 ? 'closeAll' : 'close' });
  return rows;
}

/** A new list with id added at the end or taken out; a full list takes no other. */
export function togglePin(list, id) {
  if (list.includes(id)) return list.filter((x) => x !== id);
  return list.length >= MAX_BAR_PINS ? list : [...list, id];
}

/** A new list with id at place <to> (clamped to the ends); unchanged when id is not in it. */
export function movePin(list, id, to) {
  if (!list.includes(id)) return list;
  const next = list.filter((x) => x !== id);
  next.splice(Math.max(0, Math.min(next.length, to)), 0, id);
  return next;
}

/** Where a dragged button lands: the number of the other pinned buttons whose middle (x) lies left of the pointer. */
export function dropIndex(middles, x) {
  return middles.filter((m) => m < x).length;
}
