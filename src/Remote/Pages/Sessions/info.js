/* =====================================================================
 * The info of the session bands, without a DOM (tests/frontend/session/info.test.mjs): the three load percentages from the answer of the sysinfo door, the levels of a bar, the level of the connection dot and
 * the text of the connection. docs/PLAN-SESSION-UI.md, "Info". The server already cut the agent's answer down to { cpu, ram, disk } (AgentDoor, SysInfo): what is not a number from 0 to 100 is dropped here too.
 * ===================================================================== */
export const WARN_AT = 75, DANGER_AT = 90, STALE_MS = 10_000, SYS_POLL_MS = 3000, SYS_PAUSE_MS = 30_000, SLOW_MS = 300, RECENT_MS = 5 * 60_000;

/** { cpu, ram, disk } as whole percents (a missing or wrong number is null). */
export function loadPercents(body) {
  const one = (v) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(100, Math.max(0, Math.round(v))) : null);
  const b = body && typeof body === 'object' ? body : {};
  return { cpu: one(b.cpu), ram: one(b.ram), disk: one(b.disk) };
}
/** ok below 75, warn from 75, danger from 90. */
export const barLevel = (v) => (v >= DANGER_AT ? 'danger' : v >= WARN_AT ? 'warn' : 'ok');
/** A reading older than 10 s is dimmed. */
export const isStale = (now, at) => !(at > 0) || now - at > STALE_MS;
/** The dot: bad = not connected or reconnecting; warn = reaction over 300 ms or reconnected in the last 5 minutes; else ok. */
export function connLevel({ connected, reconnecting = false, ms = null, reconnectedAt = 0, now = 0 }) {
  if (!connected || reconnecting) return 'bad';
  if ((ms !== null && ms > SLOW_MS) || (reconnectedAt > 0 && now - reconnectedAt < RECENT_MS)) return 'warn';
  return 'ok';
}
/** "60 fps · 35 ms · 2.1 MB/s" (a computer) or "35 ms · 60 fps" (a phone); a terminal has no picture, so only "35 ms". kbps is kilobit per second; the number format is the caller's. */
export function connText({ fps, ms, kbps }, fmt = (n) => String(n), { phone = false, terminal = false } = {}) {
  const f = `${Math.round(fps || 0)} fps`, m = ms === null || ms === undefined ? '– ms' : `${Math.round(ms)} ms`;
  if (terminal) return m;
  if (phone) return `${m} · ${f}`;
  return `${f} · ${m} · ${fmt((kbps || 0) / 8000)} MB/s`;
}
