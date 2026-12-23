/* =====================================================================
 * Dragging with the mouse (docs/DECISIONS.md 42): one controller for every drop target of a session page. While something is dragged over a target, that target is covered by a large sign that says which server and which folder it
 * goes to, or why it cannot take it. A drag of rows inside the page carries its own type and is known here; text dragged in from elsewhere is ignored. The sign goes when the drag ends, also outside the window: a
 * dragover comes again and again while the pointer is over the page, so a short silence ends it. What a drop means is dropPlan() of files-logic.js. Texts only as textContent.
 * ===================================================================== */
import { t } from './i18n.js';
import { el } from './session-core.js';
import { icon } from './sicons.js';
import { DRAG_TYPE, dropPlan, downloadUrl } from './files-logic.js';

const SILENCE_MS = 300;
const zones = new WeakMap();
let rows = null;          // what is dragged from a list of this page: { kind: 'rows', conn, items }
let sign = null, signKey = '', timer = 0, listening = false;

/** A row drag begins (dragstart of a list). items: [{ path, name, isDirectory }]. */
export function dragRows(event, conn, items) {
  rows = { kind: 'rows', conn, items };
  const dt = event.dataTransfer;
  dt.setData(DRAG_TYPE, '1');
  if (items.length === 1 && !items[0].isDirectory) dt.setData('DownloadURL', downloadUrl(location.origin, conn, items[0].path, items[0].name, false));       // Chromium: dropped on the desktop it downloads
  dt.effectAllowed = 'copy';
}

function hide() { clearTimeout(timer); sign?.remove(); sign = null; signKey = ''; }
function end() { rows = null; hide(); }

function texts(zone, plan) {
  if (!plan.ok) return { title: t('rs.js.f.drop_no'), sub: t('rs.js.f.why_' + plan.why) };
  if (plan.action === 'type') return { title: t('rs.js.f.drop_path'), sub: '' };
  const title = t('rs.js.f.drop_title', { name: zone.server });
  if (zone.kind === 'picture') return { title, sub: t('rs.js.f.drop_clip') };
  return { title, sub: zone.folder ? t('rs.js.f.drop_folder', { path: zone.folder }) : t(zone.kind === 'terminal' ? 'rs.js.f.drop_cwd' : 'rs.js.f.drop_home') };
}

function show(box, zone, plan) {
  const { title, sub } = texts(zone, plan), r = box.getBoundingClientRect();
  const key = [zone.server, title, sub, r.left, r.top, r.width, r.height].join('|');
  if (sign && key === signKey) return;
  sign?.remove();
  signKey = key;
  sign = el('div', 'f-sign' + (plan.ok ? '' : ' no'));
  sign.setAttribute('role', 'status');
  Object.assign(sign.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
  sign.append(icon(plan.ok ? 'monitor' : 'x'), el('b', 'f-sign-name', zone.server), el('span', 'f-sign-title', title));
  if (sub) sign.append(el('span', 'f-sign-sub', sub));
  (document.querySelector('.rs-session') || document.body).append(sign);      // inside the session, so it shows in full screen too
}

/** What the event drags: our rows, files of the computer, or something foreign (null). */
function sourceOf(dt) {
  const types = [...(dt?.types || [])];
  if (types.includes(DRAG_TYPE)) return rows;
  return types.includes('Files') ? { kind: 'own' } : null;
}

function find(event) {
  const box = event.target?.closest?.('[data-fdrop]');
  return box && zones.has(box) ? { box, zone: zones.get(box)(event.target) } : { box: null, zone: null };
}

function onOver(e) {
  const source = sourceOf(e.dataTransfer), { box, zone } = find(e);
  clearTimeout(timer); timer = setTimeout(hide, SILENCE_MS);
  const refuse = () => { e.preventDefault(); e.dataTransfer.dropEffect = 'none'; };
  if (!zone) {
    hide();
    if (source) refuse();          // a file let go beside a target must not leave the page
    return;
  }
  if (!source) { hide(); refuse(); e.stopPropagation(); return; }
  const plan = dropPlan(source, zone, zone.writes);
  show(zone.box || box, zone, plan);
  if (plan.ok && plan.action === 'pass') return;          // the terminal or the picture takes it, as before
  e.preventDefault(); e.stopPropagation();
  e.dataTransfer.dropEffect = plan.ok ? 'copy' : 'none';
}

function onDrop(e) {
  const source = sourceOf(e.dataTransfer), { zone } = find(e);
  hide();
  if (!source) { if (zone) { e.preventDefault(); e.stopPropagation(); } return; }
  if (!zone) return;
  const plan = dropPlan(source, zone, zone.writes);
  if (plan.ok && plan.action === 'pass') return;
  e.preventDefault(); e.stopPropagation();
  rows = null;
  if (plan.ok) zone.run(plan, source, e.dataTransfer);
}

function listen() {
  if (listening) return;
  listening = true;
  document.addEventListener('dragover', onOver, true);
  document.addEventListener('drop', onDrop, true);
  document.addEventListener('dragend', end, true);
}

/**
 * Makes an element a target. describe(eventTarget) -> { kind: 'folder' | 'terminal' | 'picture', conn, server, folder, writes, box?, run(plan, source, dataTransfer) } ('' folder: the home, or the terminal's current one).
 */
export function dropZone(element, describe) {
  zones.set(element, describe);
  element.dataset.fdrop = '1';
  listen();
}
