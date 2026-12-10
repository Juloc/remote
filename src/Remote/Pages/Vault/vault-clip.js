/**
 * Vault: die Zwischenablage nach dem Kopieren wieder leeren (Entscheidung 11 (e)). Kein DOM; Schreiben, `navigator`, `document` und die Uhr werden
 * uebergeben, so laeuft es in node mit Attrappen (tests/frontend/vault/clip.test.mjs).
 *
 * Nach einem Kopieren aus dem Tresor (Passwort, verstecktes Feld, Benutzer, 2FA-Code) wird die Zwischenablage nach 60 Sekunden geleert, sofort beim
 * Sperren und beim Verlassen der Seite. Nur wenn sie noch das enthaelt, was wir hineingelegt haben: ist `clipboard-read` erlaubt, wird das gelesen
 * (hat die Person inzwischen etwas anderes kopiert, bleibt es); sonst (kein Lesen erlaubt) wird ohne Pruefung geleert, aber nur bei Fokus der Seite
 * (der Browser verweigert das Schreiben sonst). Ohne Fokus bleibt der Auftrag stehen und `retry()` (bei `focus`) holt ihn nach. Es gibt nie eine
 * Abfrage an die Person: `clipboard-read` wird nur gelesen, wenn es schon "granted" ist.
 */
export const CLEAR_AFTER_MS = 60_000;

/**
 * @param {{write: (text: string) => Promise<{ok: boolean}|boolean|undefined>, nav?: Navigator, doc?: Document, ms?: number, setTimer?: Function, clearTimer?: Function}} o
 *   `write`: legt Text in die Zwischenablage (clipperm.js `copyToDevice`).
 */
export function createClipboardGuard({ write, nav = globalThis.navigator, doc = globalThis.document, ms = CLEAR_AFTER_MS, setTimer = setTimeout, clearTimer = clearTimeout } = {}) {
  let pending = null, timer = null, waiting = false;

  const mayRead = async () => {
    try { return !!nav?.clipboard?.readText && (await nav.permissions.query({ name: 'clipboard-read' })).state === 'granted'; } catch { return false; }
  };
  const focused = () => !doc?.hasFocus || doc.hasFocus();

  /** Merkt, dass `text` jetzt in der Zwischenablage liegt, und startet die 60 Sekunden neu. */
  function wrote(text) {
    clearTimer(timer);
    pending = String(text);
    waiting = false;
    timer = setTimer(() => { clear(); }, ms);
  }

  /**
   * Leert jetzt. Antwort: 'none' (nichts zu tun), 'kept' (die Zwischenablage enthaelt etwas anderes), 'cleared', 'later' (kein Fokus oder das Schreiben
   * ging nicht; `retry()` versucht es wieder).
   */
  async function clear() {
    if (pending === null) return 'none';
    const mine = pending;
    clearTimer(timer); timer = null;
    if (await mayRead()) {
      let now = null;
      try { now = await nav.clipboard.readText(); } catch { now = null; }
      if (pending !== mine) return 'kept';                                // copied again meanwhile: that copy has its own timer
      if (now !== null && now !== mine) { pending = null; waiting = false; return 'kept'; }
    }
    if (!focused()) { waiting = true; return 'later'; }
    let ok = false;
    try { const r = await write(''); ok = r === true || r?.ok === true; } catch { ok = false; }
    if (pending !== mine) return 'kept';
    if (!ok) { waiting = true; return 'later'; }
    pending = null; waiting = false;
    return 'cleared';
  }

  /** Wenn die Seite den Fokus wieder hat: ein offener Auftrag wird nachgeholt. */
  function retry() { return waiting ? clear() : Promise.resolve('none'); }

  return { wrote, clear, retry, pending: () => pending !== null };
}
