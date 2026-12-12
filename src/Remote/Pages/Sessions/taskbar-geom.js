/* =====================================================================
 * The machine's own panel (taskbar) as a strip at the edge of its picture: the pure arithmetic, no DOM. tb = { side: 'bottom' | 'top' | 'left' | 'right', p }, p pixels of the machine
 * (high for top and bottom, wide for left and right). The machine is asked for the window plus the strip, the page shows the rest: the window bar of the page replaces the panel, which is
 * cut out of the picture (the agent reports the work area, remote-apps.js panelFromWorkarea). All sizes are pixels of the machine, whole numbers.
 * Moved from JulOS 0.37 (desktop-taskbar-geom.js; the marking by hand and the strip in the dock were not ported). Tests: tests/frontend/session/taskbar-geom.test.mjs.
 * ===================================================================== */

export const SIDES = ['bottom', 'top', 'left', 'right'];
export const MIN_P = 8;
const horizontal = (tb) => tb.side === 'bottom' || tb.side === 'top';

/** Eine gespeicherte oder gelieferte Angabe pruefen: gueltige Seite, ganze Groesse zwischen MIN_P und 400, sonst null (keine Leiste). */
export function normalizeTb(v) {
  if (!v || typeof v !== 'object' || !SIDES.includes(v.side)) return null;
  const p = Math.round(Number(v.p));
  if (!Number.isFinite(p) || p < MIN_P || p > 400) return null;
  return { side: v.side, p };
}

/** Groesse, die an die VM geht: die Flaeche des Fensters plus die Leiste (ohne Leiste unveraendert). */
export function vmSize(want, tb) {
  if (!tb) return { w: want.w, h: want.h };
  return horizontal(tb) ? { w: want.w, h: want.h + tb.p } : { w: want.w + tb.p, h: want.h };
}

/** Der Streifen im Bild der VM: { x, y, w, h } (Quellrechteck fuer drawImage). p wird auf das Bild begrenzt (mindestens ein Pixel bleibt fuer das Fenster). */
export function stripRect(vm, tb) {
  const p = Math.min(tb.p, (horizontal(tb) ? vm.h : vm.w) - 1);
  switch (tb.side) {
    case 'bottom': return { x: 0, y: vm.h - p, w: vm.w, h: p };
    case 'top': return { x: 0, y: 0, w: vm.w, h: p };
    case 'left': return { x: 0, y: 0, w: p, h: vm.h };
    default: return { x: vm.w - p, y: 0, w: p, h: vm.h };
  }
}

/** Der Teil des Bildes fuer das Fenster (alles ausser dem Streifen). */
export function workRect(vm, tb) {
  if (!tb) return { x: 0, y: 0, w: vm.w, h: vm.h };
  const s = stripRect(vm, tb);
  switch (tb.side) {
    case 'bottom': return { x: 0, y: 0, w: vm.w, h: vm.h - s.h };
    case 'top': return { x: 0, y: s.h, w: vm.w, h: vm.h - s.h };
    case 'left': return { x: s.w, y: 0, w: vm.w - s.w, h: vm.h };
    default: return { x: 0, y: 0, w: vm.w - s.w, h: vm.h };
  }
}

/** Verschiebung des ganzen Bildes im Fenster (in Pixeln der VM, vor dem Skalieren): oben und links rutscht der Streifen aus dem Bild. */
export function displayOffset(vm, tb) {
  const r = workRect(vm, tb);
  return { x: 0 - r.x, y: 0 - r.y };      // 0 - statt Minus: kein -0
}
