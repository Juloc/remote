/* =====================================================================
 * The clipboard of a session page put together (docs/DECISIONS.md 39): the history of this browser (clip-history.js), shared between its pages (clip-share.js) and kept through a navigation (clip-keep.js), the
 * pins (clip-pins.js), what feeds it and pastes from it (clip-wire.js) and the panel (clip-sheet.js). Both session pages call this once. No logic of its own.
 * ===================================================================== */
import { createClipHistory } from './clip-history.js';
import { createClipShare } from './clip-share.js';
import { createClipKeep } from './clip-keep.js';
import { createClipWire } from './clip-wire.js';
import { createPins } from './clip-pins.js';
import { buildClipSheet } from './clip-sheet.js';
import { thumbnail, saveBlob, writeImage, asPng } from './clip-device.js';
import { copyToDevice } from './clipperm.js';
import { door } from './session-core.js';
import { t } from './i18n.js';

/**
 * @param {{root: HTMLElement, spec: object, panel: object, pane: object, say: (text:string, ms?:number)=>void, actions: object, tools: object, files?: {rows: (ref:string)=>object[]|null}}} o
 * actions: see createClipWire; tools: what the folded part of the panel offers (clip-sheet.js); files: the rows of the files the machine offers now.
 */
export function createClipboard({ root, spec, panel, pane, say, actions, tools, files, others, phone }) {
  const person = root.dataset.person || '';
  const history = createClipHistory();
  const keep = createClipKeep({ history, person });
  const share = createClipShare({ history, person });
  const pins = createPins({ request: (method, path, body) => door(method, path, body), onSignedOut: () => share.signOut() });
  const why = (word) => say(t('rs.js.clip_none_' + word), 4000);
  let sheet = null;
  const wire = createClipWire({
    history, conn: spec.id, name: spec.name, kind: spec.kind, say: why, thumbnail, actions,
    ask: (text, run) => { panel.open('clip'); sheet.ask(text, run); },
  });
  const copyText = async (text) => say((await copyToDevice(text)).ok ? t('rs.js.clip_copied') : t('rs.js.clip_copy_failed'));
  const copyImage = async (blob) => {
    try { await writeImage(await asPng(blob)); say(t('rs.js.clip_image_copied'), 2200); }
    catch (e) { say((e && e.message) || t('rs.js.clip_image_copy_failed'), 3600); }
  };
  sheet = buildClipSheet({
    t, sheet: pane, say, history, pins, insert: (entry) => wire.insert(entry), tools, files, others, phone, copyText, copyImage, saveBlob,
  });
  history.onChange(() => sheet.refresh());
  pins.onChange(() => sheet.refresh());
  pane.hooks({ onOpen: () => { sheet.build(); pins.load(); } });
  return { history, share, keep, pins, wire, sheet };
}
