/* The info of a band: the word for a bad line and the connection text, and the load of the machine, which the bars draw (load-view.js). This file only sets text and classes (SEC-05). */
import { el } from './session-core.js';
import { isStale } from './info.js';
import { t } from './i18n.js';

export function createInfo({ phone = false } = {}) {
  const node = el('div', 'rinfo' + (phone ? ' phinfo-conn' : ''));
  const dot = el('small'), text = el('span'); dot.hidden = true;          // the state of the line as a word, only when something is wrong (the owner, 23 Dec 2026: no dots)
  if (phone) node.append(dot);          // a computer puts the word in the connection button (pc-bars.js)
  node.append(text);
  let at = 0, load = null, now = { ms: null, fps: 0, kbps: 0, level: 'bad' };
  return {
    node, dot,
    /** The other layout (a width change): a phone shows the word in front of the text; a computer's bar takes the word into its connection button when it is built. */
    setPhone(on) { node.classList.toggle('phinfo-conn', !!on); if (on) node.prepend(dot); else dot.remove(); },
    /** The values behind the text, for the numbers of the PC bar: { ms, fps, kbps, level }. */
    sample: () => now,
    setConn(level, line, values) { now = { ms: null, fps: 0, kbps: 0, ...values, level }; dot.hidden = level === 'ok'; const word = level === 'bad' ? t('rs.js.line_lost') : level === 'warn' ? t('rs.js.line_slow') : ''; if (dot.textContent !== word) dot.textContent = word; if (text.textContent !== line) text.textContent = line; },
    /** The load of the machine (info.js loadOf), null when nothing is known. */
    setLoad(next, time = Date.now()) { load = next; at = time; },
    /** { load, old } for the bars: old when the last reading is some asks ago. */
    load: (time = Date.now()) => ({ load, old: !!load && isStale(time, at) }),
  };
}
