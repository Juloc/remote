/* =====================================================================
 * How busy the machine of a session is (docs/DECISIONS.md 54): what the bar says in short and the rows with the exact sizes, both from the answer of /api/remote/load (info.js loadOf). Text only through textContent (SEC-05); the rows are the
 * base's Meter. Tests of the words: tests/frontend/session/load-view.test.mjs.
 * ===================================================================== */
import { el } from './session-core.js';
import { barLevel } from './info.js';

const GB = 1024 ** 3;
/** "11 von 21 GB", under 10 with one decimal, a big disk in TB; both numbers have the unit of the whole. */
export function sizeText(used, total, { t, num }) {
  const [unit, by] = total >= 1000 * GB ? ['TB', GB * 1024] : total >= GB ? ['GB', GB] : ['MB', 1024 ** 2];
  const whole = total / by, one = (n) => num(n / by, whole < 10 || unit === 'TB' ? 1 : 0);
  return t('rs.js.ld.of', { used: one(used), total: one(total) + ' ' + unit });
}

/** The disk that stands for all in the bar: "/" (the server puts it first), else the fullest. */
export const mainDisk = (disks) => (!disks.length ? null : disks[0].name === '/' ? disks[0] : disks.reduce((a, b) => (b.percent > a.percent ? b : a)));

/** The short numbers: [{ id, label, percent }], only what is known. */
export function loadShort(load, t) {
  if (!load) return [];
  const disk = mainDisk(load.disks);
  return [['cpu', 'CPU', load.cpu], ['ram', 'RAM', load.ram?.percent], ['disk', t('rs.js.ld.disk'), disk?.percent]].filter((x) => typeof x[2] === 'number').map(([id, label, percent]) => ({ id, label, percent }));
}

/** The exact rows: [{ label, text, percent }]; every disk by itself, with its place when there are several. */
export function loadRows(load, { t, num }) {
  if (!load) return [];
  const rows = [];
  if (typeof load.cpu === 'number') {
    const cores = load.cores ? t(load.cores === 1 ? 'rs.js.ld.core' : 'rs.js.ld.cores', { n: load.cores }) : '';
    rows.push({ label: load.cpuMean ? t('rs.js.ld.cpu_mean') : 'CPU', text: [cores, load.cpu + ' %'].filter(Boolean).join(' · '), percent: load.cpu });
  }
  if (load.ram) rows.push({ label: 'RAM', text: `${sizeText(load.ram.used, load.ram.total, { t, num })} · ${load.ram.percent} %`, percent: load.ram.percent });
  for (const d of load.disks) rows.push({ label: t('rs.js.ld.disk_long') + (load.disks.length > 1 || d.name !== '/' ? ' ' + d.name : ''), text: `${sizeText(d.used, d.total, { t, num })} · ${d.percent} %`, percent: d.percent });
  return rows;
}

const TONE = { ok: '', warn: 'amb', danger: 'red' };
export const toneOf = (percent) => TONE[barLevel(percent)];
/** All of it as lines of text (a title, the name of the button for a screen reader). */
export const loadTitle = (load, o) => loadRows(load, o).map((r) => `${r.label}: ${r.text}`).join('\n');

/** The three small columns. */
export function columns(short) {
  const box = el('span', 'ldb'); box.setAttribute('aria-hidden', 'true');
  for (const x of short) { const i = el('i', toneOf(x.percent)); i.style.setProperty('--v', x.percent + '%'); box.append(i); }
  return box;
}

/** The rows with the sizes. */
export function rowsNode(load, o) {
  const box = el('div', 'ldl');
  for (const r of loadRows(load, o)) {
    const row = el('div', 'meter-row' + ({ warn: ' warn', danger: ' danger' }[barLevel(r.percent)] || '')), head = el('div', 'meter-head'), bar = el('span', 'meter'), fill = el('i', 'mfill');
    row.setAttribute('role', 'meter'); row.setAttribute('aria-label', r.label); row.setAttribute('aria-valuemin', '0'); row.setAttribute('aria-valuemax', '100'); row.setAttribute('aria-valuenow', String(r.percent)); row.setAttribute('aria-valuetext', r.text);
    head.append(el('span', 'meter-label', r.label), el('span', 'meter-text', r.text));
    fill.style.setProperty('--v', r.percent + '%'); bar.append(fill); row.append(head, bar); box.append(row);
  }
  return box;
}
