/* =====================================================================
 * The info of the session bands, without a DOM (tests/frontend/session/info.test.mjs): the load of the machine from the answer of the server, the levels of a bar, the level of the connection dot and
 * the text of the connection. docs/PLAN-SESSION-UI.md, "Info". The server already cut the source down (MachineLoad); what is not a number is dropped here too.
 * ===================================================================== */
export const WARN_AT = 75, DANGER_AT = 90, STALE_MS = 16_000, SYS_POLL_MS = 5000, SYS_PAUSE_MS = 30_000, SLOW_MS = 300, RECENT_MS = 5 * 60_000;

/** The answer of /api/remote/load as { cpu, cores, cpuMean, ram, disks }, sizes in bytes; a missing or wrong number is null and a wrong disk is left out. null: nothing is known. */
export function loadOf(body) {
  if (!body || typeof body !== 'object' || body.available !== true) return null;
  const pct = (v) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(100, Math.max(0, Math.round(v))) : null);
  const size = (x) => (x && typeof x === 'object' && Number.isFinite(x.used) && Number.isFinite(x.total) && x.total > 0 && x.used >= 0 && pct(x.percent) !== null ? { name: typeof x.name === 'string' ? x.name : '', used: x.used, total: x.total, percent: pct(x.percent) } : null);
  const load = { cpu: pct(body.cpu), cores: Number.isInteger(body.cores) && body.cores > 0 ? body.cores : null, cpuMean: body.cpuMean === true, ram: size(body.ram), disks: (Array.isArray(body.disks) ? body.disks : []).map(size).filter(Boolean) };
  return load.cpu === null && !load.ram && !load.disks.length ? null : load;
}
/** ok below 75, warn from 75, danger from 90. */
export const barLevel = (v) => (v >= DANGER_AT ? 'danger' : v >= WARN_AT ? 'warn' : 'ok');
/** A reading older than three asks is dimmed. */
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
