/**
 * Vault: Text in eine Sitzung tippen, ohne Tottasten. Reine Logik ohne DOM (node-Test: tests/frontend/vault/type.test.mjs).
 *
 * Warum nicht ueber die Tasten: auf einem deutschen Rechner ist "^" (und "´", "`") eine Tottaste: kommt sie als Taste an, wartet der Rechner auf
 * den naechsten Buchstaben, und aus "^4" wird "⁴" (aus "´a" ein "á"). Ein Passwort muss genau so ankommen, wie es gespeichert ist. Darum geht jedes
 * Zeichen als das Zeichen selbst und nie als Taste der Belegung:
 *  - RDP: ein Unicode-Tastenereignis je UTF-16-Einheit (Nachricht 6; der Server macht daraus Druck und Loslassen als TS_UNICODE_KEYBOARD_EVENT,
 *    das keine Tottaste kennt). Ein Zeichen ausserhalb der Grundebene sind zwei Einheiten, wie RDP es verlangt.
 *  - VNC: das Keysym des Zeichens (Nachricht 18): Latin-1 als es ist, alles andere 0x01000000 + Codepunkt (X11), Druck und Loslassen.
 *  - SSH: die UTF-8-Bytes des Textes (das macht TerminalView.sendText, nicht dieses Modul).
 * Steuerzeichen werden nicht getippt (kein Enter, kein Tab, kein Escape): ein Passwort hat keine, und ein Zeilenende im Eintrag soll nichts
 * abschicken. Darum prueft `typedText` den Text VOR dem Tippen, in jeder Art (auch SSH, wo die Bytes sonst ungefiltert in die Shell gingen):
 * enthaelt er Steuerzeichen oder ist er zu lang, wird nichts getippt (`vault.type_invalid`), nie ein Teil davon.
 */

export const OUT_UNICODE = 6;
export const OUT_KEYSYM = 18;
/** So viele Zeichen tippt eine Anfrage hoechstens (ein Passwort ist kuerzer; Notizen werden nie getippt). */
export const MAX_TYPE_CHARS = 512;

/** Das Keysym eines Zeichens (X11), oder 0, wenn es nicht getippt wird (Steuerzeichen, einzelne Surrogate). */
export function keysymOf(cp) {
  if (cp < 0x20 || cp === 0x7f || (cp >= 0x80 && cp < 0xa0) || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) return 0;
  return cp < 0x100 ? cp : 0x01000000 + cp;
}

/** Die Zeichen, die getippt werden (ohne Steuerzeichen), hoechstens MAX_TYPE_CHARS; `cut` sagt, dass abgeschnitten wurde. */
export function typable(text) {
  const all = [...String(text ?? '')].filter((ch) => keysymOf(ch.codePointAt(0)) !== 0);
  return { chars: all.slice(0, MAX_TYPE_CHARS), cut: all.length > MAX_TYPE_CHARS };
}

/**
 * Der Text genau so, wie er getippt wuerde, oder null, wenn dabei etwas wegfiele oder abgeschnitten wuerde (Steuerzeichen wie \n \r \x1b,
 * einzelne Surrogate, mehr als MAX_TYPE_CHARS Zeichen). Nie ein Teil: wer null bekommt, tippt nichts und meldet `vault.type_invalid`.
 */
export function typedText(text) {
  const s = String(text ?? '');
  const { chars, cut } = typable(s);
  return cut || chars.length !== [...s].length ? null : chars.join('');
}

/**
 * Die Nachrichten an den Bildschirm-Socket. `keysyms`: eine VNC-Sitzung. Rueckgabe: Liste von Uint8Array.
 */
export function typeMessages(text, { keysyms = false } = {}) {
  const out = [];
  for (const ch of typable(text).chars) {
    const cp = ch.codePointAt(0);
    if (keysyms) {
      const sym = keysymOf(cp);
      for (const down of [1, 0]) {
        const b = new DataView(new ArrayBuffer(6));
        b.setUint8(0, OUT_KEYSYM); b.setUint32(1, sym); b.setUint8(5, down);
        out.push(new Uint8Array(b.buffer));
      }
    } else {
      for (let i = 0; i < ch.length; i++) out.push(Uint8Array.of(OUT_UNICODE, ch.charCodeAt(i) >> 8, ch.charCodeAt(i) & 255));
    }
  }
  return out;
}
