/* =====================================================================
 * Which parts of the session frame a connection gets (docs/DECISIONS.md 20), without a DOM (tests/frontend/session/session-parts.test.mjs). The frame is the same for a picture (RDP, VNC) and a terminal (SSH): the same top band,
 * the same bottom band, the same key rows. The picture's own parts (frame rate, display zoom, sound, the keys panel of a computer) do not exist for a terminal; the machine's windows and the load bars exist for both,
 * but only when the connection has a machine with an agent.
 * ===================================================================== */
export const MAX_MENU_ROWS = 8;

/** { kind: 'rdp' | 'vnc' | 'ssh', machine: the connection has a machine of JulOS } -> the parts of the frame. */
export function bandParts({ kind, machine = false }) {
  const picture = kind !== 'ssh';
  return {
    fps: picture,            // "60 fps" in the info line
    zoom: picture,           // the display zoom of the top band (a terminal has the font size in the menu)
    sound: picture,
    keysPanel: picture,      // the keys panel of a computer (a terminal types its keys itself)
    clip: true,
    taskbar: !!machine,      // the window taskbar / chips, only with an agent (it may still turn out that there is none)
    load: !!machine,         // the load bars, only with an agent
  };
}

/** The rows of the terminal's connection menu, in order: Reconnect, Full screen, Font size -, Font size +, Search, Open address, Password from the vault (only with a vault), Disconnect. */
export function terminalMenuKeys({ vault = false, fullscreen = true } = {}) {
  return ['reconnect', ...(fullscreen ? ['fullscreen'] : []), 'fontSmaller', 'fontLarger', 'search', 'openUrl', ...(vault ? ['vault'] : []), 'disconnect'];
}
