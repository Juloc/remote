/* =====================================================================
 * How busy the machine of a session is (docs/DECISIONS.md 54): what the bar says in short and the rows with the exact sizes, both from the answer of /api/remote/load (info.js loadOf). Text only through textContent (SEC-05); the rows are the
 * base's Meter. Tests of the words: tests/frontend/session/load-view.test.mjs.
 * ===================================================================== */
import { el } from './session-core.js';
import { barLevel, WARN_AT, DANGER_AT } from './info.js';
import { sign } from './session-signs.js';

const GB = 1024 ** 3;
/** "11 von 21 GB", under 10 with one decimal, a big disk in TB; both numbers have the unit of the whole. */
export function sizeText(used, total, { t, num }) {
  const [unit, by] = total >= 1000 * GB ? ['TB', GB * 1024] : total >= GB ? ['GB', GB] : ['MB', 1024 ** 2];
  const whole = total / by, one = (n) => num(n / by, whole < 10 || unit === 'TB' ? 1 : 0);
  return t('rs.js.ld.of', { used: one(used), total: one(total) + ' ' + unit });
}

/** The disk that stands for all in the bar: "/" (the server puts it first), else the fullest. */
export const mainDisk = (disks) => (!disks.length ? null : disks[0].name === '/' ? disks[0] : disks.reduce((a, b) => (b.percent > a.percent ? b : a)));

/** "9,5 / 21 GB": the size in the bar, beside its meter; one decimal under 10 (7,5 GB), none when it is a whole number. */
export function shortSize(used, total, { t, num }) {
  const [unit, by] = total >= 1000 * GB ? ['TB', GB * 1024] : total >= GB ? ['GB', GB] : ['MB', 1024 ** 2];
  const one = (n) => { const v = Math.round((n / by) * 10) / 10; return num(v, v < 10 && !Number.isInteger(v) ? 1 : 0); };
  return t('rs.js.ld.short', { used: one(used), total: one(total) + ' ' + unit });
}

/** The short numbers: [{ id, label, percent, text }], only what is known; text is what the bar says beside the meter (o: { t, num }; without num only the percent). */
export function loadShort(load, t, num = null) {
  if (!load) return [];
  const disk = mainDisk(load.disks);
  return [['cpu', 'CPU', load.cpu], ['ram', 'RAM', load.ram?.percent], ['disk', t('rs.js.ld.disk'), disk?.percent]].filter((x) => typeof x[2] === 'number').map(([id, label, percent]) => {
    const part = id === 'ram' ? load.ram : id === 'disk' ? disk : null;
    return { id, label, percent, text: part && num ? shortSize(part.used, part.total, { t, num }) : percent + ' %' };
  });
}

/** The exact rows: [{ id, label, part, hint, text, percent }] (part: the place of a disk, small behind its name; hint: what the short name leaves out); every disk by itself, with its place when there are several. */
export function loadRows(load, { t, num }) {
  if (!load) return [];
  const rows = [];
  if (typeof load.cpu === 'number') {
    const cores = load.cores ? t(load.cores === 1 ? 'rs.js.ld.core' : 'rs.js.ld.cores', { n: load.cores }) : '';
    rows.push({ id: 'cpu', label: 'CPU', hint: load.cpuMean ? t('rs.js.ld.cpu_mean') : '', text: [cores, load.cpu + ' %'].filter(Boolean).join(' · '), percent: load.cpu });
  }
  if (load.ram) rows.push({ id: 'ram', label: 'RAM', text: `${sizeText(load.ram.used, load.ram.total, { t, num })} · ${load.ram.percent} %`, percent: load.ram.percent });
  for (const d of load.disks) rows.push({ id: 'disk', label: t('rs.js.ld.disk'), part: load.disks.length > 1 || d.name !== '/' ? d.name : '', text: `${sizeText(d.used, d.total, { t, num })} · ${d.percent} %`, percent: d.percent });
  return rows;
}

const TONE = { ok: '', warn: 'amb', danger: 'red' };
export const toneOf = (percent) => TONE[barLevel(percent)];
/** All of it as lines of text (a title, the name of the button for a screen reader). */
export const loadTitle = (load, o) => loadRows(load, o).map((r) => `${r.hint || r.label}${r.part ? ' ' + r.part : ''}: ${r.text}`).join('\n');

/**
 * The load in the bar of a computer: a sign, the name, the size and its bar (the base's inline Meter, a b-meter that follows data-value and data-text). Called again with the next reading it changes only the figures, in their place;
 * it draws anew when another set of them is known. The node is `box`; returns whether the set changed.
 */
export function paintMeters(box, short) {
  const ids = short.map((x) => x.id).join();
  const anew = box.dataset.ids !== ids;
  if (anew) {
    box.dataset.ids = ids;
    box.replaceChildren(...short.map((x) => {
      const one = el('span', 'xld'), m = el('b-meter', 'meter-row meter-inline'), bar = el('span', 'meter'); one.dataset.load = x.id;
      for (const [k, v] of [['role', 'meter'], ['aria-valuemin', '0'], ['aria-valuemax', '100'], ['data-name', x.label], ['data-warn', String(WARN_AT)], ['data-danger', String(DANGER_AT)]]) m.setAttribute(k, v);
      bar.append(el('i', 'mfill')); m.append(el('span', 'meter-text'), el('span', 'meter-pct'), bar);
      one.append(sign(x.id), el('span', 'xldn', x.label), m);
      return one;
    }));
  }
  for (const x of short) {
    const one = box.querySelector(`[data-load="${x.id}"]`), m = one.querySelector('b-meter');
    if (m.dataset.value !== String(x.percent)) m.dataset.value = String(x.percent);
    if (m.dataset.text !== x.text) m.dataset.text = x.text;
    one.title = `${x.label}: ${x.text}` + (x.text === x.percent + ' %' ? '' : ` · ${x.percent} %`);
  }
  return anew;
}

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
    row.setAttribute('role', 'meter'); row.setAttribute('aria-label', (r.hint || r.label) + (r.part ? ' ' + r.part : '')); row.setAttribute('aria-valuemin', '0'); row.setAttribute('aria-valuemax', '100'); row.setAttribute('aria-valuenow', String(r.percent)); row.setAttribute('aria-valuetext', r.text);
    const label = el('span', 'meter-label', r.label); label.prepend(sign(r.id)); if (r.part) label.append(el('small', '', r.part)); if (r.hint) row.title = r.hint;
    head.append(label, el('span', 'meter-text', r.text));
    fill.style.setProperty('--v', r.percent + '%'); bar.append(fill); row.append(head, bar); box.append(row);
  }
  return box;
}
