/* =====================================================================
 * Which parts of the session frame a connection gets (docs/DECISIONS.md 20 and 22), without a DOM (tests/frontend/session/session-parts.test.mjs). The frame is the same for a picture (RDP, VNC) and a terminal (SSH): the same top band,
 * the same bottom band, the same key rows. The picture's own parts (frame rate, display zoom, sound, the Windows menu) do not exist for a terminal; the machine's windows and the load bars exist for both,
 * but only when the connection has a machine with an agent. Here too: the rows of the PC band's menus and of the phone sheet, the zoom presets, the volume and the touch-mode row.
 * ===================================================================== */
export const MAX_MENU_ROWS = 15;

/** { kind: 'rdp' | 'vnc' | 'ssh', machine: the connection has a machine of JulOS } -> the parts of the frame. */
export function bandParts({ kind, machine = false }) {
  const picture = kind !== 'ssh';
  return {
    fps: picture,            // "60 fps" in the info line
    zoom: picture,           // the display zoom of the top band (a terminal has the font size in the View menu)
    sound: picture,
    keysPanel: picture,      // the keys panel of a computer (a terminal has its own, shorter one)
    clip: true,
    taskbar: !!machine,      // the window taskbar / chips, only with an agent (it may still turn out that there is none)
    load: !!machine,         // the load bars, only with an agent
  };
}

/** The rows of the terminal's phone sheet, in order: Copy, Paste, Reconnect, Full screen, Font size -, +, reset, Search, Open address, Password from the vault (only with a vault), Disconnect. */
export function terminalMenuKeys({ vault = false, fullscreen = true } = {}) {
  return ['copy', 'paste', 'newTab', 'closeTab', 'files', 'reconnect', ...(fullscreen ? ['fullscreen'] : []), 'fontSmaller', 'fontLarger', 'fontReset', 'search', 'openUrl', ...(vault ? ['vault'] : []), 'disconnect'];
}

/* ---------- decision 22: the top band of a computer (as in JulOS 0.37), the sheet of a phone ---------- */

/** The menus of the top band in order, by kind: the connection, then Keys, Combos, View, Windows (a picture with an agent), Sound (RDP), and the clipboard button. A terminal has no Windows and no Sound. */
export function bandMenus({ kind, machine = false }) {
  const picture = kind !== 'ssh';
  return ['connection', 'keys', 'combos', 'view', ...(picture && machine ? ['windows'] : []), ...(kind === 'rdp' ? ['sound'] : []), 'clip'];
}

/** The rows of the connection menu of a computer, in order. The vault has its own button in the bar; its row is here only where that button cannot be seen (the desk's title bar). */
export function connectionMenuKeys({ kind, vault = false, inDesk = false, own = false }) {
  // in a desk window the way back to the list is the desk's (the window closes, decision 21), so the row goes
  return ['reconnect', 'fullscreen', ...(kind === 'ssh' ? ['openUrl'] : ['extra', own ? 'pinback' : 'popout', 'diagAudio', 'diagClip']), ...(vault ? ['vault'] : []), ...(inDesk ? [] : ['back']), 'disconnect'];
}

/** The keys menu: which rows a kind has. The picture has the Windows key, Ctrl+Alt+Del and the Win hold key; the terminal does not. */
export function keysMenuKeys({ kind }) {
  const picture = kind !== 'ssh';
  return {
    // "To the remote PC", the first rows of the Keys menu (the owner's reference of 18 Dec): text keys and the chord they send
    rows: picture ? [['rs.js.k_cad', 'ctrl+alt+delete'], ['rs.js.k_alttab', 'alt+tab'], ['rs.js.k_ctrlesc', 'ctrl+esc'], ['rs.js.k_win', 'win']] : [['rs.js.k_ctrlc', 'ctrl+c'], ['rs.js.k_ctrld', 'ctrl+d'], ['rs.js.k_esc', 'esc'], ['rs.js.k_tab', 'tab']],
    keys: [['Esc', 'esc'], ['Tab', 'tab'], ['Shift+Tab', 'shift+tab'], ...(picture ? [['Win', 'win'], ['Ctrl+Alt+Del', 'ctrl+alt+delete']] : [])],
    holds: picture ? ['ctrl', 'alt', 'shift', 'super'] : ['ctrl', 'alt', 'shift'],
    nav: [['←', 'left'], ['↑', 'up'], ['↓', 'down'], ['→', 'right'], ['Enter', 'enter'], ['⌫', 'backspace'], ['Del', 'delete'], ['Home', 'home'], ['End', 'end'], ['PgUp', 'pageup'], ['PgDn', 'pagedown']],
    fkeys: Array.from({ length: 12 }, (_, i) => ['F' + (i + 1), 'f' + (i + 1)]),
  };
}

/** The rows of the phone sheet, in order, no section labels. A terminal has its font and search rows; RDP has sound, volume and speed; VNC has resolution and frame rate but no sound. */
export function phoneSheetKeys({ kind, vault = false }) {
  if (kind === 'ssh') return terminalMenuKeys({ vault });
  return ['reconnect', 'fullscreen', 'extra', ...(kind === 'rdp' ? ['sound', 'volume', 'mic', 'performance'] : []), 'resolution', 'dispSize', 'frameRate', 'perfLine', 'touchMode', 'touchSettings', 'keyboardFollows', 'keyboardMode', 'autoKb', 'diagAudio', 'diagClip', ...(vault ? ['vault'] : []), 'disconnect'];
}

export const ZOOM_PRESETS = [75, 100, 125, 150, 200];
export const VOLUMES = [100, 75, 50, 25, 0];
/** The volume of a choice (percent) as the gain of the audio output (0 to 1). */
export const volumeToGain = (pct) => { const n = Number(pct); return Number.isFinite(n) ? Math.min(1, Math.max(0, n / 100)) : 1; };
/** The nearest entry of the list for a gain (what the list shows as checked). */
export const nearestVolume = (gain) => { const p = Math.round(Math.min(1, Math.max(0, Number(gain) || 0)) * 100); return VOLUMES.reduce((a, b) => (Math.abs(b - p) < Math.abs(a - p) ? b : a)); };
const VOL_KEY = 'rs.volume';
/** The volume is kept on this device (percent, one of the list). */
export function loadVolume(storage) { try { const raw = storage.getItem(VOL_KEY), v = Number(raw); return raw !== null && VOLUMES.includes(v) ? v : 100; } catch { return 100; } }
export function saveVolume(storage, pct) { try { storage.setItem(VOL_KEY, String(pct)); } catch { /* this page only */ } }

/**
 * The zoom entries of the View menu. A fixed resolution has no zoom (the picture has the machine's own size): the steps and presets are greyed, nothing is checked.
 * @returns {{ fixed: boolean, percent: number, presets: { pct: number, checked: boolean, disabled: boolean }[], stepsDisabled: boolean }}
 */
export function zoomState({ percent, fixed }) {
  return { fixed: !!fixed, percent, stepsDisabled: !!fixed, presets: ZOOM_PRESETS.map((pct) => ({ pct, disabled: !!fixed, checked: !fixed && Math.abs(percent - pct) <= 3 })) };
}

export const TOUCH_MODES = [['tablet', 'tab.modeTablet'], ['direct', 'tab.modeMouse'], ['pad', 'touch.modePad']];
/** The value row "Touch mode": the current mode (an unknown one is tablet) and the three choices; label(key) names a text key. */
export function touchModeRow(mode, label) {
  const cur = TOUCH_MODES.some(([m]) => m === mode) ? mode : 'tablet';
  return { value: label(TOUCH_MODES.find(([m]) => m === cur)[1]), items: TOUCH_MODES.map(([m, key]) => ({ id: m, label: label(key), checked: m === cur })) };
}
