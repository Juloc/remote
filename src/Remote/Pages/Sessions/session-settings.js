/* =====================================================================
 * What a session's menu may change about the connection (decision 19): the pure rules, no browser in here (tests/frontend/session/session-settings.test.mjs).
 *   kept in the connection (every device sees it; POST /api/remote/session-settings):  sound (RDP), speed over looks (RDP), resolution (RDP, VNC)
 *   kept on this device only (localStorage, sizegate.js):                              the zoom (rs.k.<id>) and the frame rate (rs.q.<id>)
 * Sound is the button of the session (it also plays or stops the sound at once); speed and resolution are menu entries.
 * ===================================================================== */

/** The resolutions the server accepts (ConnectionRules.Resolutions); '' is "like the window". */
export const RESOLUTIONS = ['', '1280x720', '1600x900', '1920x1080', '2560x1440'];

/** Which settings a kind has. A terminal has none of them (its frame has no picture to size and no sound). */
export function settingsOf(kind) {
  return { sound: kind === 'rdp', performance: kind === 'rdp', resolution: kind === 'rdp' || kind === 'vnc', frameRate: kind === 'rdp' || kind === 'vnc' };
}

/** The body of the request that keeps one setting: only the changed field, so the others stay as stored. Null when the kind has no such setting or the value is wrong. */
export function patchOf(kind, id, key, value) {
  const has = settingsOf(kind);
  if (!id || !has[key]) return null;
  if (key === 'resolution') return RESOLUTIONS.includes(value) ? { connection: id, resolution: value } : null;
  if (key === 'sound' || key === 'performance') return typeof value === 'boolean' ? { connection: id, [key]: value } : null;
  return null;
}

/**
 * Whether a changed value only takes effect after a reconnect. connectedWith is what the running connection was opened with: sound off at connect means the machine sends none, so turning it on needs a new
 * connection (turning it off does not: the page just stops playing); speed over looks is a flag of the connect; the resolution is asked of the machine live.
 */
export function needsReconnect(key, value, connectedWith) {
  if (key === 'sound') return value === true && connectedWith.sound === false;
  if (key === 'performance') return value !== connectedWith.performance;
  return false;
}

/** The list of the resolution entries of the menu: { value, label, checked }; label(value) names a value (the caller's texts). */
export function resolutionEntries(current, label) {
  return RESOLUTIONS.map((value) => ({ value, label: label(value), checked: value === (current || '') }));
}
