/* The info of a band (docs/PLAN-SESSION-UI.md, "Info"): the word for a bad line and the connection text, and, with an agent, three bars with the number inside (CPU, RAM, Disk; 58 x 16 px, dimmed when older than 10 s).
 * What is drawn comes from info.js; this file only sets text and classes (SEC-05). */
import { el } from './session-core.js';
import { barLevel, isStale } from './info.js';
import { t } from './i18n.js';

const BARS = [['cpu', 'CPU'], ['ram', 'RAM'], ['disk', 'Disk']];

export function createInfo({ phone = false } = {}) {
  const node = el('div', 'rinfo' + (phone ? ' phinfo-conn' : ''));
  const dot = el('small'), text = el('span'); dot.hidden = true;          // the state of the line as a word, only when something is wrong (the owner, 23 Dec 2026: no dots)
  if (phone) node.append(dot);          // a computer puts the word in the connection button (pc-bars.js)
  node.append(text);
  const wrap = el('div', 'rbars'); wrap.hidden = true;
  const bars = {};
  for (const [id, label] of BARS) {
    const b = el('div', 'ld ok'); b.setAttribute('role', 'meter'); b.setAttribute('aria-label', label); b.setAttribute('aria-valuemin', '0'); b.setAttribute('aria-valuemax', '100');
    const fill = el('i'), num = el('b'); b.append(fill, num); wrap.append(b); bars[id] = { b, fill, num, label };
  }
  let at = 0, now = { ms: null, fps: 0, kbps: 0, level: 'bad' };
  return {
    node, bars: wrap, dot,
    /** The other layout (a width change): a phone shows the word in front of the text; a computer's bar takes the word into its connection button when it is built. */
    setPhone(on) { node.classList.toggle('phinfo-conn', !!on); if (on) node.prepend(dot); else dot.remove(); },
    /** The values behind the text, for the numbers of the PC bar: { ms, fps, kbps, level }. */
    sample: () => now,
    setConn(level, line, values) { now = { ms: null, fps: 0, kbps: 0, ...values, level }; dot.hidden = level === 'ok'; const word = level === 'bad' ? t('rs.js.line_lost') : level === 'warn' ? t('rs.js.line_slow') : ''; if (dot.textContent !== word) dot.textContent = word; if (text.textContent !== line) text.textContent = line; },
    /** loads = { cpu, ram, disk } (null: no agent / nothing yet). */
    setLoad(loads, now = Date.now()) {
      wrap.hidden = !loads;
      if (!loads) return;
      at = now;
      for (const [id] of BARS) {
        const v = loads[id], b = bars[id];
        b.b.hidden = v === null || v === undefined;
        if (b.b.hidden) continue;
        b.b.className = 'ld ' + barLevel(v); b.b.setAttribute('aria-valuenow', String(v)); b.fill.style.setProperty('--v', v + '%'); b.num.textContent = `${b.label} ${v} %`;
      }
      wrap.classList.remove('stale');
    },
    /** Called every second: dims the bars when the last reading is old. */
    tick(now = Date.now()) { if (!wrap.hidden) wrap.classList.toggle('stale', isStale(now, at)); },
  };
}
