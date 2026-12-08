/* =====================================================================
 * The settings of the touch control as a sheet (docs/TOUCH.md of JulOS): mode, right click, hold time, scrolling, pointer speed. Moved from JulOS (touch-settings.js), written as DOM nodes (SEC-05).
 * The settings belong to the page (kept in this browser, see touch-session.js); here is only the surface. A try area shows what a gesture does without sending anything to the session.
 * ===================================================================== */
import { t } from './i18n.js';
import { el } from './session-core.js';
import { TouchGestures, TOUCH_DEFAULTS, HOLD_MIN, HOLD_MAX } from './touch-gestures.js';
import { TouchUi, bindSurface } from './touch-ui.js';

/** provider: { get: () => cfg, set: (patch) => void } */
export function openTouchSettings(provider) {
  const dlg = el('dialog', 'rs-sheet tt-sheet');
  let tryBind = null, tryUi = null, tryG = null, tryText = null;

  const seg = (name, options, value) => {
    const box = el('div', 'tt-seg'); box.setAttribute('role', 'radiogroup');
    for (const [v, label] of options) {
      const b = el('button', '', label); b.type = 'button'; b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', String(v === value));
      b.addEventListener('click', () => { provider.set({ [name]: v }); if (tryG) tryG.setConfig(provider.get()); if (name === 'mode') render(); else for (const x of box.children) x.setAttribute('aria-checked', String(x === b)); });
      box.append(b);
    }
    return box;
  };
  const field = (label, node) => { const f = el('div', 'tt-field'); f.append(el('span', '', label), node); return f; };
  const check = (name, label, on) => {
    const w = el('label', 'tt-check'), i = el('input'); i.type = 'checkbox'; i.checked = on;
    i.addEventListener('change', () => { provider.set({ [name]: i.checked }); if (tryG) tryG.setConfig(provider.get()); });
    w.append(i, el('span', '', label)); return w;
  };
  const range = (name, min, max, step, value, fmt) => {
    const w = el('div', 'tt-range'), i = el('input'), out = el('output', '', fmt(value));
    i.type = 'range'; i.min = min; i.max = max; i.step = step; i.value = value;
    i.addEventListener('input', () => { const v = Number(i.value); out.textContent = fmt(v); provider.set({ [name]: v }); if (tryG) tryG.setConfig(provider.get()); });
    w.append(i, out); return w;
  };

  function stopTry() { if (tryBind) tryBind.dispose(); if (tryUi) tryUi.dispose(); tryBind = tryUi = tryG = null; }
  function render() {
    stopTry();
    const c = provider.get(), tablet = c.mode === 'tablet', pad = c.mode === 'pad';
    const box = el('div', 'tt-try'); tryText = el('span', '', tablet ? t('tab.tryHint') : t('touch.tryHint')); box.append(tryText);
    const kids = [el('h2', '', t('touch.title')), el('p', 'tt-hint', t('touch.intro')), box,
      field(t('touch.mode'), seg('mode', [['tablet', t('tab.modeTablet')], ['direct', t('tab.modeMouse')], ['pad', t('touch.modePad')]], c.mode))];
    if (tablet) {
      kids.push(el('p', 'tt-hint', t('tab.rules')));
      kids.push(field(t('tab.pinch'), seg('pinch', [['off', t('tab.pinchOff')], ['view', t('tab.pinchView')]], c.pinch === 'size' ? 'off' : c.pinch)));
    }
    kids.push(field(t('touch.right'), seg('rightClick', [['hold', t('touch.rightHold')], ['two', t('touch.rightTwo')], ['both', t('touch.rightBoth')]], c.rightClick)));
    kids.push(field(t('touch.hold'), range('holdMs', HOLD_MIN, HOLD_MAX, 50, c.holdMs, (v) => t('touch.ms', { n: v }))));
    kids.push(field(t('touch.scrollDir'), seg('scrollDir', [['natural', t('touch.dirNatural')], ['classic', t('touch.dirClassic')]], c.scrollDir)));
    kids.push(field(t('touch.scrollSpeed'), seg('scrollSpeed', [['slow', t('touch.speedSlow')], ['normal', t('touch.speedNormal')], ['fast', t('touch.speedFast')]], c.scrollSpeed)));
    if (pad) { kids.push(field(t('touch.padSpeed'), range('padSpeed', 0.6, 3, 0.1, c.padSpeed, (v) => t('touch.times', { n: v.toFixed(1) })))); kids.push(check('tapDrag', t('touch.tapDrag'), c.tapDrag)); }
    if (c.mode === 'direct') kids.push(check('fingerDrag', t('touch.fingerDrag'), c.fingerDrag));
    kids.push(check('vibrate', t('touch.vibrate'), c.vibrate));
    const row = el('div', 'rs-actions');
    const reset = el('button', 'rs-btn', t('touch.reset')), close = el('button', 'rs-btn primary', t('rs.js.keyrows.close'));
    reset.type = close.type = 'button';
    reset.addEventListener('click', () => { provider.set({ ...TOUCH_DEFAULTS }); render(); });
    close.addEventListener('click', () => dlg.close());
    row.append(reset, close); kids.push(row);
    dlg.replaceChildren(...kids);
    // the try area
    tryG = new TouchGestures(provider.get()); tryUi = new TouchUi(box, () => provider.get().vibrate);
    const say = (s) => { tryText.textContent = s; };
    tryBind = bindSurface(box, tryG, (acts) => {
      for (const a of acts) {
        tryUi.show(a);
        if (a.type === 'ring' && a.phase === 'ready') say(t('tab.tryReady'));
        else if (a.type === 'ring' && a.phase === 'armed') say(t('tab.tryArmed'));
        else if (a.type === 'click') say(a.button === 'right' ? t('touch.tryRight') : a.how === 'double' ? t('tab.tryDouble') : a.how === 'long' ? t('tab.tryLong') : t('touch.tryLeft'));
        else if (a.type === 'zoom') say(t('tab.tryZoom', { p: Math.round(a.ratio * 100) }));
        else if (a.type === 'pan') say(t('tab.tryPan'));
        else if (a.type === 'press') say(t('touch.tryDrag'));
        else if (a.type === 'release') say(t('touch.tryReleased'));
        else if (a.type === 'scroll') say(t('touch.tryScroll'));
        else if (a.type === 'pinch') say(t('touch.tryPinch', { p: Math.round(a.ratio * 100) }));
        else if (a.type === 'zoomReset') say(t('touch.tryZoomReset'));
      }
    });
  }
  dlg.addEventListener('close', () => { stopTry(); dlg.remove(); });
  render();
  document.body.append(dlg); dlg.showModal();
}
