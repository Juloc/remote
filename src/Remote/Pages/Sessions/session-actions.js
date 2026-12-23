/* =====================================================================
 * The one list of what a session can do: the menus of the bar on a PC and the sheet of the phone read it, so both show the same entries, in the same order, with the same signs and texts (the approved plan of the look, part 2).
 * No DOM, no handlers: a page decides what it can do ("can") and draws each entry by its type; tests/frontend/session/session-actions.test.mjs holds the order.
 *
 *   menusOf({ kind: 'rdp' | 'vnc' | 'ssh', device: 'pc' | 'phone' })      [{ id, sign, text, off }]   off: the place is kept but dead (the phone keeps all six)
 *   entriesOf(menu, { kind, device, can: (id) => boolean })              [{ id, type, sign?, text?, more?, danger? }]   lines only between entries that are there
 *
 * Signs are names of session-signs.js, texts are keys of i18n.js. Types: row (more: opens a page inside the menu) | switch | seg (a choice, the items below) | chips | zoom | font | search | slider | level |
 * keys (a grid, the items below) | hold | head | line | note | and the blocks the page draws itself: numbers, own, files, transfers, clips.
 * ===================================================================== */

export const MENUS = {
  net: { sign: 'net', text: 'rs.js.sm.net' },
  keys: { sign: 'kb', text: 'rs.js.sm.keys' },
  screen: { sign: 'monitor', text: 'rs.js.sm.screen' },
  term: { sign: 'term', text: 'rs.js.sm.term' },
  sound: { sign: 'vol', text: 'rs.js.sm.sound' },
  files: { sign: 'folder', text: 'rs.js.sm.files' },
  clip: { sign: 'clip', text: 'rs.js.sm.clip' },
};

/** The menus of a session in their order. A terminal has no sound and "Terminal" in the place of "Screen"; a VNC server has no sound either. The phone keeps the place of the missing one, dead. */
export function menusOf({ kind, device = 'pc' }) {
  const ids = ['net', 'keys', kind === 'ssh' ? 'term' : 'screen', 'sound', 'files', 'clip'];
  const off = (id) => id === 'sound' && kind !== 'rdp';
  return ids.filter((id) => device === 'phone' || !off(id)).map((id) => ({ id, ...MENUS[id], off: off(id) }));
}

/** The combinations of the grid at the top of "Keys": [id, the chord as keys-shortcuts.js reads it, text key or plain label]. */
export const KEY_GRID = [['cad', 'ctrl+alt+delete', 'rs.js.sm.k_cad'], ['win', 'win', 'Win'], ['alttab', 'alt+tab', 'Alt+Tab'], ['altf4', 'alt+f4', 'Alt+F4'], ['ctrlesc', 'ctrl+esc', 'rs.js.sm.k_ctrlesc'], ['print', 'print', 'rs.js.sm.k_print'], ['esc', 'esc', 'Esc'], ['tab', 'tab', 'Tab']];
export const F_KEYS = Array.from({ length: 12 }, (_, i) => ['f' + (i + 1), 'f' + (i + 1), 'F' + (i + 1)]);
/** The keys that are held: [the name key-rows.js knows, text key or plain label]. */
export const HOLD_KEYS = [['ctrl', 'rs.js.sm.k_ctrl'], ['alt', 'Alt'], ['shift', 'rs.js.sm.k_shift'], ['super', 'Win']];
/** A label of the lists above: a text key is translated, everything else is the label itself. */
export const labelOf = (label, t) => (label.startsWith('rs.') ? t(label) : label);

/** The choices of the "seg" entries: [value, text key]. */
export const CHOICES = {
  numbersMode: [['numbers', 'rs.js.sm.numbers'], ['signs', 'rs.js.sm.signs']],
  finger: [['pad', 'rs.js.sm.f_pad'], ['direct', 'rs.js.sm.f_direct'], ['tablet', 'rs.js.sm.f_swipe']],
  resolution: [['window', 'rs.js.sm.res_window'], ['fixed', 'rs.js.sm.res_fixed']],
  picture: [['sharp', 'rs.js.sm.sharp'], ['fast', 'rs.js.sm.fast']],
  show: [['desktop', 'rs.js.sm.desktop'], ['apps', 'rs.js.sm.apps']],
  kbMove: [['pan', 'rs.js.sm.kb_pan'], ['follow', 'rs.js.sm.kb_follow']],
};

const line = { type: 'line' };
/* One row of the lists: e(id, type, sign, text key, more fields). on: 'pc' | 'phone'; for: the kinds that have it. */
const e = (id, type, sign, text, more = {}) => ({ id, type, sign, text, ...more });
const row = (id, sign, text, more) => e(id, 'row', sign, text, more);
const toggle = (id, sign, text, more) => e(id, 'switch', sign, text, more);

const LISTS = {
  net: [
    e('numbers', 'numbers', 'activity', 'rs.js.sm.numbers'),
    e('numbersMode', 'seg', null, 'rs.js.sm.show_at_top', { on: 'pc' }),
    toggle('numbersTop', 'activity', 'rs.js.sm.numbers_top', { on: 'phone' }),
    row('reconnect', 'refresh', 'rs.js.reconnect'),
    row('extra', 'copy', 'rs.js.sm.extra'),
    row('onPhone', 'phone', 'rs.js.sm.on_phone', { on: 'pc' }),
    row('onPc', 'laptop', 'rs.js.sm.on_pc', { on: 'phone' }),
    row('programs', 'grid', 'rs.js.sm.programs', { more: true }),
    row('password', 'key', 'rs.js.sm.password'),
    line,
    row('notes', 'edit', 'rs.js.sm.notes', { more: true }),
    row('edit', 'sliders', 'rs.js.sm.edit'),
    row('diag', 'activity', 'rs.js.sm.diag', { more: true }),
    line,
    row('disconnect', 'x', 'rs.js.sm.disconnect'),
    row('logout', 'logout', 'rs.js.sm.logout', { danger: true }),
  ],
  keys: [
    row('editRow', 'edit', 'rs.js.sm.edit_row', { on: 'phone' }),
    e('grid', 'keys', null, null, { keys: KEY_GRID, cols: 4 }),
    e('fkeys', 'keys', null, null, { keys: F_KEYS, cols: 6 }),
    e('holdHead', 'head', null, 'rs.js.sm.hold'),
    e('hold', 'hold', null, null),
    e('ownHead', 'head', null, 'rs.js.sm.own'),
    e('own', 'own', null, null),
    row('combo', 'plus', 'rs.js.sm.combo', { on: 'pc' }),
    row('texts', 'text', 'rs.js.sm.texts', { more: true }),
    line,
    row('outs', 'kb', 'rs.js.sm.outs', { on: 'pc', more: true }),
    e('kbMove', 'seg', null, 'rs.js.sm.picture', { on: 'phone' }),
    e('kbKind', 'seg', null, 'rs.js.sm.typing', { on: 'phone' }),
    toggle('autoKb', 'kb', 'rs.js.sm.auto_kb', { on: 'phone' }),
    toggle('fitKeys', 'kb', 'rs.js.fit.switch', { on: 'phone' }),
  ],
  screen: [
    e('finger', 'seg', null, 'rs.js.sm.finger', { on: 'phone' }),
    row('touchSettings', 'sliders', 'rs.js.touch_settings', { on: 'phone' }),
    e('zoom', 'zoom', null, 'rs.js.zoom'),
    e('zoomSteps', 'chips', null, 'rs.js.zoom'),
    e('resolution', 'seg', null, 'rs.js.sm.resolution'),
    e('fixedSizes', 'chips', null, 'rs.js.sm.resolution'),
    e('picture', 'seg', null, 'rs.js.sm.picture'),
    e('fps', 'seg', null, 'rs.js.sm.fps'),
    e('show', 'seg', null, 'rs.js.sm.show'),
    line,
    row('rotate', 'phone', 'rs.js.sm.rotate', { on: 'phone' }),
    row('fullscreen', 'full', 'rs.js.fullscreen'),
    row('popout', 'external', 'rs.js.sm.popout', { on: 'pc' }),
    row('pinback', 'external', 'rs.js.pinback', { on: 'pc' }),
    row('redraw', 'refresh', 'rs.js.sm.redraw'),
    toggle('perfLine', 'activity', 'rs.js.perf_line'),
  ],
  term: [
    e('search', 'search', 'search', 'rs.js.search'),
    e('font', 'font', null, 'rs.js.sm.font'),
    row('newTab', 'plus', 'rs.js.tab_new'),
    row('splitRight', 'splitr', 'rs.js.pane_right'),
    row('splitDown', 'splitd', 'rs.js.pane_down'),
    row('closePane', 'x', 'rs.js.pane_close'),
    line,
    row('copy', 'copy', 'rs.js.copy'),
    row('paste', 'paste', 'rs.js.paste'),
    row('openUrl', 'globe', 'term.openUrl'),
    row('programs', 'play', 'rs.js.wb_add', { more: true }),
    line,
    row('fullscreen', 'full', 'rs.js.fullscreen'),
    row('popout', 'external', 'rs.js.sm.popout', { on: 'pc' }),
  ],
  sound: [
    toggle('sound', 'vol', 'rs.js.sm.sound'),
    e('volume', 'slider', null, 'rs.js.volume'),
    line,
    toggle('mic', 'mic', 'rs.js.mic'),
    e('micLevel', 'level', null, 'rs.js.mic'),
    line,
    row('diagSound', 'activity', 'rs.js.sm.diag', { more: true }),
  ],
  files: [
    e('files', 'files', null, null),
    e('transfers', 'transfers', null, null),
    row('sendFile', 'upload', 'rs.js.sm.send_file'),
    row('sendFolder', 'folder', 'rs.js.sm.send_folder'),
    row('photo', 'image', 'rs.js.l_photo_send', { on: 'phone' }),
  ],
  clip: [
    e('clips', 'clips', null, null),
    line,
    toggle('autoPaste', 'image', 'rs.js.sm.auto_photo'),
    e('secrets', 'note', 'lock', 'rs.js.sm.no_passwords'),
  ],
};

/** The entries of one menu for this session. "can" is asked for every id that is not a line or a heading; a heading goes with its block, and lines stand only between entries that are there. */
export function entriesOf(menu, { kind, device = 'pc', can = () => true }) {
  const list = (LISTS[menu] || []).filter((x) => x.type === 'line' || x.type === 'head' || ((!x.on || x.on === device) && can(x.id)));
  const out = [];
  list.forEach((x, i) => {
    if (x.type === 'head' && !(list[i + 1] && list[i + 1].type !== 'line' && list[i + 1].type !== 'head')) return;
    if (x.type === 'line' && (!out.length || out[out.length - 1].type === 'line')) return;
    out.push(x);
  });
  while (out.length && out[out.length - 1].type === 'line') out.pop();
  return out;
}

/** The numbers of the link: "18 ms · 60 Bilder · 12 Mbit/s", short "18 ms"; a terminal has only the time; '' while there is none. */
export function linkNumbers({ ms, fps, kbps }, { short = false, terminal = false, t, num }) {
  // only what there is: a picture that stands still has no pictures a second (one now and then, the clock, is none), and a time that was not measured yet is no dash
  const parts = [ms === null || ms === undefined ? '' : num(ms, 0) + ' ms'];
  if (!short && !terminal) parts.push(fps >= 2 ? `${num(fps, 0)} ${t('rs.js.sm.frames')}` : '', kbps >= 50 ? `${num(kbps / 1000, kbps >= 10000 ? 0 : 1)} Mbit/s` : '');
  return parts.filter(Boolean).join(' · ');
}
