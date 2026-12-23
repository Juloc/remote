/* =====================================================================
 * The open machines side by side (docs/PLAN-TABS.md): a strip of tabs over frames of this server's own pages. A frame stays where it is while another is in front (visibility, never display: its size must stay, else the
 * machine would change its resolution), so switching loads nothing. Which are open is kept for this browser tab (tabs-model.js); what a page in a tab may ask is the object rsTabs (tab-host.js).
 * On a phone there is no strip, the height belongs to the picture: the name in the bar of a session leads to the others.
 * ===================================================================== */
import { t } from './i18n.js';
import { el } from './session-core.js';
import { icon } from './sicons.js';
import { START, TabsModel, loadPlace, savePlace } from './tabs-model.js';
import { isSessionHref, inDeskWindow, readDeskPage } from './desk-open.js';
import { tabKey } from './tab-host.js';
import { followVisibleArea } from './phone-area.js';
import { MEDIA_QUERY, isPhone } from './vault-phone-logic.js';

const ALLOW = 'fullscreen; microphone; clipboard-read; clipboard-write; autoplay';
const root = document.querySelector('.rs-tabs');
if (root) Tabs(root);

function Tabs(rootEl) {
  const asked = /^[0-9a-f-]{36}$/i.exec(new URLSearchParams(location.search).get('open') || '')?.[0];
  // in a window of the desk every machine has a window of its own: this page is not needed there
  if (inDeskWindow(readDeskPage())) { location.replace(asked ? '/session/' + asked : '/connections'); return; }

  const model = TabsModel.load(sessionStorage), parts = new Map();          // id -> { frame, tab, name, handle, bad }
  const strip = el('div', 'rt-strip'), list = el('div', 'rt-list'), body = el('div', 'rt-body');
  list.setAttribute('role', 'tablist'); list.setAttribute('aria-label', t('rs.js.tabs.label'));
  const place = el('button', 'btn ibtn rt-place'); place.type = 'button'; place.append(icon('layout'));
  strip.append(list, place);
  rootEl.classList.add('full-window'); rootEl.replaceChildren(strip, body);
  document.documentElement.classList.add('rs-live');

  const query = matchMedia(MEDIA_QUERY);
  const layout = () => { const side = loadPlace(localStorage); rootEl.classList.toggle('rt-phone', isPhone(query)); rootEl.classList.toggle('rt-left', side === 'left'); list.setAttribute('aria-orientation', side === 'left' ? 'vertical' : 'horizontal'); place.title = t(side === 'left' ? 'rs.js.tabs.to_top' : 'rs.js.tabs.to_left'); place.setAttribute('aria-label', place.title); };
  place.addEventListener('click', () => { savePlace(localStorage, loadPlace(localStorage) === 'left' ? 'top' : 'left'); layout(); });
  query.addEventListener('change', layout); layout();
  followVisibleArea({ root: rootEl, onKeyboard: () => {} });

  /* ---------- one tab ---------- */
  function make(id, href) {
    const frame = el('iframe', 'rt-frame'), tab = el('button', 'btn rt-tab'), sign = el('span', 'rt-sign'), name = el('span', 'rt-name', id === START ? t('rs.js.tabs.start') : t('rs.js.connecting'));
    const p = { id, frame, tab, name, sign, handle: null, href, loaded: false, kind: '' };
    frame.allow = ALLOW; frame.title = name.textContent;
    tab.type = 'button'; tab.id = 'tab-' + id; tab.setAttribute('role', 'tab'); sign.append(icon(id === START ? 'grid' : 'monitor')); tab.append(sign, name);
    tab.addEventListener('click', () => { model.show(id); render(); });
    if (id !== START) {
      const x = el('span', 'rt-x'); x.title = t('rs.js.tabs.close'); x.append(icon('x')); x.addEventListener('click', (e) => { e.stopPropagation(); shut(id); }); tab.append(x);
      tab.addEventListener('auxclick', (e) => { if (e.button === 1) { e.preventDefault(); shut(id); } });
      drag(p);
    }
    frame.addEventListener('load', () => loaded(p));
    parts.set(id, p); body.append(frame);
    return p;
  }
  const load = (p) => { if (!p.loaded) { p.loaded = true; p.frame.src = p.href; } };

  /** The page in a frame is there: its name for the tab, and what the frame of the list may not do. */
  function loaded(p) {
    let doc = null; try { doc = p.frame.contentDocument; } catch { /* the browser's own error page */ }
    if (!doc || !p.loaded) return;
    const path = p.frame.contentWindow.location.pathname;
    if (p.id === START) {
      if (isSessionHref(path)) { p.frame.contentWindow.location.replace('/connections'); host.open(path); return; }          // a form of the list led to a session (quick connect)
      if (!path.startsWith('/connections')) { location.href = path; return; }          // signed out, or another page of the app: the whole window goes there
      doc.addEventListener('click', (e) => {
        const a = e.target.closest?.('a[href]'), href = a?.getAttribute('href') || '';
        if (a && !e.defaultPrevented && href.startsWith('/') && !href.startsWith('/connections') && !isSessionHref(href) && !a.target) { e.preventDefault(); location.href = href; }
      });
      doc.addEventListener('keydown', (e) => tabKey(e, host), true);
      return;
    }
    const spec = doc.querySelector('.rs-session');
    if (!spec) { if (!isSessionHref(path)) location.href = path; return; }
    p.name.textContent = p.frame.title = spec.dataset.name; p.sign.replaceChildren(icon(spec.dataset.kind === 'ssh' ? 'terminal' : 'monitor'));
    titles();
  }

  function shut(id) { const p = parts.get(id); if (p?.handle) p.handle.end(); gone(id); }
  function gone(id) {
    const p = parts.get(id);
    if (!p || !model.close(id)) return;
    parts.delete(id); p.frame.remove(); p.tab.remove(); render();
  }

  /* ---------- the order, by dragging ---------- */
  function drag(p) {
    p.tab.draggable = true;
    p.tab.addEventListener('dragstart', (e) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/x-rs-tab', p.id); list.dataset.drag = p.id; });
    p.tab.addEventListener('dragend', () => { delete list.dataset.drag; });
    p.tab.addEventListener('dragover', (e) => { if (list.dataset.drag) { e.preventDefault(); if (list.dataset.drag !== p.id && model.move(list.dataset.drag, p.id)) render(); } });
  }

  /* ---------- what is in front ---------- */
  function titles() { const p = parts.get(model.front); document.title = p && p.id !== START ? p.name.textContent : t('rs.js.tabs.title'); }
  function render() {
    const order = [START, ...model.tabs.map((x) => x.id)];
    list.replaceChildren(...order.map((id) => parts.get(id).tab));
    for (const [id, p] of parts) {
      const front = id === model.front;
      p.tab.setAttribute('aria-selected', String(front)); p.tab.tabIndex = front ? 0 : -1;
      p.frame.classList.toggle('front', front); p.frame.inert = !front;
      if (front) load(p);
      if (p.told !== front) { p.told = front; p.handle?.front(front); }
    }
    titles(); model.save(sessionStorage);
    parts.get(model.front).tab.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  list.addEventListener('keydown', (e) => {
    const dir = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (dir) { e.preventDefault(); model.step(dir); render(); parts.get(model.front).tab.focus(); }
    if (e.key === 'Delete' && model.front !== START) { e.preventDefault(); shut(model.front); parts.get(model.front).tab.focus(); }
  });

  const byWindow = (win) => [...parts.values()].find((p) => p.frame.contentWindow === win);
  const host = window.rsTabs = {
    open(href, o) {
      const r = model.open(href, o);
      if (!r) { if (isSessionHref(href)) full(); return false; }
      if (r.made) make(r.id, href);
      render(); return true;
    },
    start() { model.show(START); render(); },
    close(win) { const p = byWindow(win); if (p) gone(p.id); },
    step(dir) { model.step(dir); render(); },
    /** The page in a tab is ready: { front(on), end() }. Returns whether it is in front now. */
    attach(win, handle) { const p = byWindow(win); if (!p) return true; p.handle = handle; return p.id === model.front; },
    /** The line of a machine is gone or back: said at its tab, for the ones in the back. */
    line(win, ok) { const p = byWindow(win); if (!p || p.bad === !ok) return; p.bad = !ok; p.tab.classList.toggle('bad', !ok); p.tab.title = ok ? '' : t('rs.js.reconnecting'); },
  };
  function full() { const n = el('p', 'rt-note', t('rs.js.tabs.full')); n.setAttribute('role', 'status'); rootEl.append(n); setTimeout(() => n.remove(), 5000); }

  document.addEventListener('keydown', (e) => tabKey(e, host), true);
  make(START, '/connections');
  for (const x of model.tabs) make(x.id, x.href);
  if (asked) { host.open('/session/' + asked); history.replaceState(null, '', '/sessions'); } else render();
  // the others of a reload follow one after the other, so the server still has their sessions
  const rest = [...parts.values()].filter((p) => p.id !== START && !p.loaded);
  rest.forEach((p, i) => setTimeout(() => { if (parts.has(p.id)) load(p); }, 1500 * (i + 1)));
}
