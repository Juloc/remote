/* =====================================================================
 * The free action list of the connection menu (JulOS 0.37 desktop-remote.js, sessionMenu: the person's own "action" keys under the name of the connection). In Remote the person's own keys are the one key store
 * of the phone editor (key-rows.js, "rs.keyrows.v2"); a key can be kept for one connection or for the whole device (the editor's "only here" switch, def.conn). The list holds the keys that are not a hold
 * key, a single key or a combination (those have their own menus): texts, shortcuts (a row of combinations) and actions of the page. Pure logic (tests/frontend/session/action-list.test.mjs).
 * ===================================================================== */
import { keyApplies } from './keys-shortcuts.js';

export const ACTION_TYPES = ['text', 'seq', 'action'];

/** The actions a connection sees, in the order of the store: [{ def, ri, i, here }] (ri, i: the place for the editor; here: kept for this connection only). The fixed bar is not part of it. */
export function actionItems(rows, ctx) {
  const out = [];
  rows.forEach((row, ri) => {
    if (row.fixed) return;
    row.items.forEach((def, i) => { if (ACTION_TYPES.includes(def.type) && keyApplies(def, ctx)) out.push({ def, ri, i, here: !!def.conn }); });
  });
  return out;
}

/**
 * The rows of the menu: each action (a tap runs it; the trail says "this connection" for one kept here), "New action" and, when there are some, "Edit" with the same list.
 * a: { t, actions: actionItems(...), label(def), press(def), add(), edit(ri, i) }
 */
export function actionMenuItems(a) {
  const t = a.t;
  return [
    ...a.actions.map(({ def, here }) => ({ label: a.label(def), trail: here ? t('rs.js.act_here') : undefined, run: () => a.press(def) })),
    { label: t('rs.js.act_new'), icon: 'plus', run: a.add },
    ...(a.actions.length ? [{ label: t('rs.js.act_edit'), icon: 'edit', choice: { title: t('rs.js.act_edit'), items: a.actions.map(({ def, ri, i }) => ({ label: a.label(def), run: () => a.edit(ri, i) })) } }] : []),
  ];
}
