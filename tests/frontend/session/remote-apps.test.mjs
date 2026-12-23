// The grouping of windows and the panel from the work area (no browser): node --test tests/frontend. Cases of the JulOS 0.37 test (remote-apps.test.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appChoices, windowsSignature, allMinimized, groupWindows, matchApp, clickAction, iconSrc, panelFromWorkarea, ICON_MAX_BYTES } from '../../../src/Remote/Pages/Sessions/remote-apps.js';

const APPS = [
  { id: 'chromium.desktop', name: 'Chromium Web Browser', icon: 'QUJD', wmclass: 'Chromium' },
  { id: 'xfce4-terminal.desktop', name: 'Xfce Terminal', icon: '', wmclass: '' },
  { id: 'org.gnome.gedit.desktop', name: 'Gedit', icon: '' },
];
const win = (id, cls, extra = {}) => ({ id, class: cls, title: cls + ' ' + id, app: cls, ...extra });
const keys = (entries) => entries.map((e) => e.key);

test('matchApp: wmclass, dann Kennung ohne .desktop, dann erstes Wort des Namens, ohne Gross und Klein', () => {
  assert.equal(matchApp(win(1, 'chromium'), APPS).id, 'chromium.desktop');                    // wmclass
  assert.equal(matchApp(win(2, 'Xfce4-terminal'), APPS).id, 'xfce4-terminal.desktop');         // Kennung
  assert.equal(matchApp(win(3, 'gedit'), APPS).id, 'org.gnome.gedit.desktop');                 // erstes Wort des Namens
  assert.equal(matchApp(win(4, 'firefox'), APPS), null);
  assert.equal(matchApp(win(5, ''), APPS), null);
  // ohne wmclass (alter Agent) ueber die Kennung; wmclass schlaegt die anderen Regeln, auch wenn ein spaeteres Programm danach passt
  const old = APPS.map(({ wmclass, ...a }) => a);
  assert.equal(matchApp(win(6, 'chromium'), old).id, 'chromium.desktop');
  assert.equal(matchApp(win(7, 'foo'), [{ id: 'foo.desktop', name: 'Foo' }, { id: 'bar.desktop', name: 'Bar', wmclass: 'FOO' }]).id, 'bar.desktop');
});

test('groupWindows: Fenster je Programm, unbekannte nach Klasse, aktiv und Symbol', () => {
  const e = groupWindows([win(1, 'Xfce4-terminal'), win(2, 'Chromium', { active: true }), win(3, 'Xfce4-terminal', { minimized: true }), win(4, 'Mystery', { icon: 'WFla' })], APPS, []);
  assert.deepEqual(keys(e), ['xfce4-terminal.desktop', 'chromium.desktop', 'class:mystery']);
  assert.deepEqual(e[0].windows.map((w) => [w.id, w.minimized]), [[1, false], [3, true]]);
  assert.equal(e[1].active, true); assert.equal(e[0].active, false);
  assert.equal(e[1].icon, 'QUJD'); assert.equal(e[2].icon, 'WFla'); assert.equal(e[2].name, 'Mystery'); assert.equal(e[2].appId, undefined);
  assert.ok(e.every((x) => x.running && !x.pinned));
});

test('groupWindows: stabil zwischen Abfragen, ein geschlossenes Fenster mischt den Rest nicht', () => {
  const first = groupWindows([win(1, 'Xfce4-terminal'), win(2, 'Chromium'), win(3, 'Xfce4-terminal')], APPS, []);
  assert.deepEqual(keys(first), ['xfce4-terminal.desktop', 'chromium.desktop']);
  const after = groupWindows([win(2, 'Chromium'), win(3, 'Xfce4-terminal'), win(9, 'Mystery')], APPS, [], keys(first));
  assert.deepEqual(keys(after), ['xfce4-terminal.desktop', 'chromium.desktop', 'class:mystery']);
});

test('clickAction: starten, nach vorn, minimieren, Liste', () => {
  assert.equal(clickAction({ windows: [] }), 'launch');
  assert.equal(clickAction({ windows: [{ id: 1, active: false }] }), 'activate');
  assert.equal(clickAction({ windows: [{ id: 1, active: true }] }), 'minimize');
  assert.equal(clickAction({ windows: [{ id: 1, active: true, minimized: true }] }), 'activate');
  assert.equal(clickAction({ windows: [{ id: 1 }, { id: 2, active: true }] }), 'list');
});

test('iconSrc: nur sauberes Base64 bis 16 KB', () => {
  assert.equal(iconSrc('QUJD'), 'data:image/png;base64,QUJD');
  assert.equal(iconSrc('QUI='), 'data:image/png;base64,QUI=');
  assert.equal(iconSrc(''), null); assert.equal(iconSrc(null), null);
  assert.equal(iconSrc('QUJ'), null);                                  // Laenge kein Vielfaches von 4
  assert.equal(iconSrc('QU"><script>'), null);
  assert.equal(iconSrc('QUJD\n'), null);
  const full = Math.floor(ICON_MAX_BYTES / 3);
  assert.ok(iconSrc('A'.repeat(full * 4) + 'AA=='));                   // 16383 + 1 = 16384 Bytes genau
  assert.equal(iconSrc('A'.repeat(full * 4) + 'AAA='), null);           // 16385 Bytes
});

test('panelFromWorkarea: die Seite mit dem breitesten Rand, plausible Tiefe, sonst keine Leiste', () => {
  const wa = (x, y, w, h, mw = 1280, mh = 800) => ({ x, y, w, h, mw, mh });
  assert.deepEqual(panelFromWorkarea(wa(0, 0, 1280, 768)), { side: 'bottom', p: 32 });
  assert.deepEqual(panelFromWorkarea(wa(0, 28, 1280, 772)), { side: 'top', p: 28 });
  assert.deepEqual(panelFromWorkarea(wa(48, 0, 1232, 800)), { side: 'left', p: 48 });
  assert.deepEqual(panelFromWorkarea(wa(0, 0, 1220, 800)), { side: 'right', p: 60 });
  assert.deepEqual(panelFromWorkarea(wa(0, 26, 1280, 734)), { side: 'bottom', p: 40 });      // zwei Leisten: nur die breitere wird geschnitten
  assert.equal(panelFromWorkarea(wa(0, 0, 1280, 800)), null);                               // keine Leiste
  assert.equal(panelFromWorkarea(wa(0, 0, 1280, 796)), null);                               // zu duenn
  assert.equal(panelFromWorkarea(wa(0, 500, 1280, 300)), null);                             // mehr als die halbe Flaeche
  assert.equal(panelFromWorkarea(wa(0, 0, 1400, 800)), null);                               // groesser als der Schirm
  assert.equal(panelFromWorkarea(null), null);
  assert.equal(panelFromWorkarea({ x: 'a' }), null);
});

test('groupWindows: angeheftete zuerst in der Reihenfolge der Person, auch wenn sie nicht laufen', () => {
  const e = groupWindows([win(1, 'Xfce4-terminal'), win(2, 'Chromium')], APPS, ['org.gnome.gedit.desktop', 'chromium.desktop', 'gone.desktop']);
  assert.deepEqual(keys(e), ['org.gnome.gedit.desktop', 'chromium.desktop', 'gone.desktop', 'xfce4-terminal.desktop']);
  assert.deepEqual(e.map((x) => [x.pinned, x.running]), [[true, false], [true, true], [true, false], [false, true]]);
  assert.equal(e[2].name, 'gone');           // nicht (mehr) installiert: der Name aus der Kennung
});

test('groupWindows: a program name that is not text (agent data) becomes text, so a click on its icon cannot throw', () => {
  const g = groupWindows([{ id: 1, app: 7 }, { id: 2, app: 7 }, { id: 3, app: { a: 1 }, class: 5 }], [], []);
  for (const e of g) assert.equal(typeof e.name, 'string');
  assert.deepEqual(g.map((e) => [e.name, e.windows.length]), [['?', 3]]);   // no text class or name: one group of the unnamed
  assert.equal(g.every((e) => (e.windows[0].title || e.name).slice(0, 60).length >= 0), true);
});

test('appChoices: sorted by name, all of them, labels cut to 60, entries without a text name dropped', () => {
  const many = Array.from({ length: 90 }, (_, i) => ({ id: 'a' + i, name: 'App ' + String(i).padStart(2, '0') }));
  const c = appChoices([{ id: 'z', name: 'Zed' }, { id: 'b', name: 'B'.repeat(70) }, null, { id: 'n', name: 5 }, ...many]);
  assert.equal(c.length, 92);
  assert.equal(c[0].label, 'App 00');
  assert.deepEqual(appChoices([{ id: 'z', name: 'Zed' }, { id: 'b', name: 'B'.repeat(70) }]), [{ id: 'b', label: 'B'.repeat(60) }, { id: 'z', label: 'Zed' }]);
  assert.deepEqual(appChoices(undefined), []);
});

test('windowsSignature: changes with a title, a minimised window, the active program or the icon size, not with nothing', () => {
  const g = (o = {}) => ({ key: 'k', name: 'N', active: false, icon: 'QUJD', windows: [{ id: 1, minimized: false, title: 'T' }], ...o });
  const base = windowsSignature([g()]);
  assert.equal(windowsSignature([g()]), base);
  assert.notEqual(windowsSignature([g({ active: true })]), base);
  assert.notEqual(windowsSignature([g({ windows: [{ id: 1, minimized: true, title: 'T' }] })]), base);
  assert.notEqual(windowsSignature([g({ windows: [{ id: 1, minimized: false, title: 'U' }] })]), base);
  assert.notEqual(windowsSignature([g({ icon: '' })]), base);
  assert.equal(windowsSignature([]), '');
});

test('allMinimized: only when there are windows and all are minimised', () => {
  assert.equal(allMinimized({ windows: [] }), false);
  assert.equal(allMinimized({ windows: [{ minimized: true }, { minimized: false }] }), false);
  assert.equal(allMinimized({ windows: [{ minimized: true }, { minimized: true }] }), true);
});
