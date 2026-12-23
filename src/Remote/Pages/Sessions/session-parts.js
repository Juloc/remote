/* =====================================================================
 * Which parts of the session frame a connection gets (docs/DECISIONS.md 20 and 22), without a DOM (tests/frontend/session/session-parts.test.mjs). The frame is the same for a picture (RDP, VNC) and a terminal (SSH): the same top band,
 * the same bottom band, the same key rows. The picture's own parts (frame rate, display zoom, sound, the Windows menu) do not exist for a terminal; the machine's windows and the load bars exist for both,
 * but only when the connection has a machine with an agent. Here too: the rows of the PC band's menus, the zoom presets and the volume (what the sheet of a phone holds is session-actions.js).
 * ===================================================================== */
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
