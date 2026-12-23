/* =====================================================================
 * The open machines side by side (docs/PLAN-TABS.md): the base's FrameTabs over the session pages of this app; the start tab is the list of connections. On a phone there is no strip, the height belongs to the
 * picture: the name in the bar of a session leads to the others.
 * ===================================================================== */
import { createFrameTabs } from '../c/FrameTabs.js';
import { serverMark } from '../c/ServerMark.js';
import { t } from './i18n.js';
import { icon } from './sicons.js';
import { isSessionHref, inDeskWindow, readDeskPage } from './desk-open.js';
import { followVisibleArea } from './phone-area.js';
import { MEDIA_QUERY, isPhone } from './vault-phone-logic.js';

/** The machine of an address, whatever page of it. */
const machineOf = (href) => (/^\/session\/([0-9a-f-]{36})/i.exec(href)?.[1] || '').toLowerCase();

const root = document.querySelector('.frame-tabs');
const asked = /^[0-9a-f-]{36}$/i.exec(new URLSearchParams(location.search).get('open') || '')?.[0];
if (root) {
  // in a window of the desk every machine has a window of its own: this page is not needed there
  if (inDeskWindow(readDeskPage())) location.replace(asked ? '/session/' + asked : '/connections');
  else start(root);
}

function start(rootEl) {
  document.documentElement.classList.add('rs-live');
  const tabs = createFrameTabs(rootEl, {
    open: asked ? '/session/' + asked : undefined,
    key: 'rs.tabs.open', title: 'Remote', start: { href: '/connections', name: t('rs.js.tabs_start'), icon: 'list' },
    allow: 'fullscreen; microphone; clipboard-read; clipboard-write; autoplay',
    isPage: isSessionHref, keyOf: machineOf,
    describe(doc, path) {
      const d = doc.querySelector('.rs-session')?.dataset;
      if (d) return { name: d.name, sign: serverMark({ key: d.id, name: d.name, sign: d.kind === 'ssh' ? 'terminal' : 'monitor', colour: d.colour, label: d.label, small: true }, rootEl) };
      return isSessionHref(path) ? { name: doc.title, sign: icon('monitor') } : null;          // a connection that is gone says so in its tab
    },
    startLoaded(win, path) {
      if (isSessionHref(path)) { win.location.replace('/connections'); tabs.open(path); return; }          // a form of the list led to a session (quick connect)
      if (!path.startsWith('/connections')) { location.href = path; return; }          // signed out, or another page of the app
      win.document.addEventListener('click', (e) => {
        const a = e.target.closest?.('a[href]'), href = a?.getAttribute('href') || '';
        if (a && !e.defaultPrevented && !a.target && href.startsWith('/') && !href.startsWith('/connections') && !isSessionHref(href)) { e.preventDefault(); location.href = href; }
      });
    },
  });
  const query = matchMedia(MEDIA_QUERY), fit = () => tabs.bare(isPhone(query));
  query.addEventListener('change', fit); fit();
  followVisibleArea({ root: rootEl, onKeyboard: () => {} });
  if (asked) history.replaceState(null, '', '/sessions');
}
