/**
 * Vault: einen Eintrag bearbeiten (Schritt 5, Entscheidung 13). Reine Logik ohne DOM und ohne Netz: das Formular pruefen, sagen ob etwas geaendert ist,
 * die Anfrage fuer `PUT /api/ciphers/{id}` bauen und die neuen Verschluesselungen vor dem Senden noch einmal lesen.
 *
 * Die Anfrage wird aus der ORIGINAL-Antwort von sync gebaut (einer Kopie, `raw`): jedes Feld, das nicht bearbeitet wird, bleibt wie es ist (folderId,
 * favorite, reprompt, archivedDate, passwordHistory, fido2Credentials, das Aenderungsdatum einer Adresse, unbekannte Felder, ...). Nur was die Person
 * geaendert hat, wird neu verschluesselt (EncString Typ 2, mit dem eigenen Schluessel des Eintrags, sonst dem Kontoschluessel; encstring.js, WebCrypto).
 * Dazu `lastKnownRevisionDate` = das Aenderungsdatum, das wir gelesen haben: der Server lehnt ab, wenn der Eintrag unterdessen woanders geaendert wurde.
 *
 * Gegen den Quelltext geprueft (Stand 10.12.2026):
 *  - bitwarden/clients, libs/common/src/vault/models/request/cipher.request.ts (CipherRequest: type, folderId, organizationId, name, notes, favorite,
 *    login{uris[{uri, match, uriChecksum}], username, password, passwordRevisionDate, totp, autofillOnPageLoad, fido2Credentials}, secureNote, fields[{name,
 *    value, type, linkedId}], passwordHistory[{password, lastUsedDate}], lastKnownRevisionDate, archivedDate, reprompt, key) und services/cipher.service.ts
 *    (updateModelfromExistingCipher: ein altes Passwort kommt VORNE in den Verlauf, `lastUsedDate` und `passwordRevisionDate` sind jetzt, hoechstens 5);
 *  - dani-garcia/vaultwarden, src/api/core/ciphers.rs (CipherData: dieselben Namen in camelCase, unbekannte Felder werden ignoriert; `name` Pflicht;
 *    `archivedDate` fehlt = der Eintrag wird aus dem Archiv geholt, darum bleibt es aus dem Original; `lastKnownRevisionDate` mehr als 1 s juenger als
 *    der Stand des Servers = Fehler "The client copy of this cipher is out of date. Resync the client and try again.").
 * Angenommen: `uriChecksum` einer geaenderten Adresse wird null (die Pruefsumme rechnet das SDK der Bitwarden-Clients, ihr Format ist hier nicht belegt; Eintraege
 * aelterer Clients und Importe haben auch keine); Verlaeufe fuer geaenderte versteckte Felder, die Bitwarden auch anlegt, legen wir nicht an.
 * Stabile Fehlercodes: vault.edit_selfcheck.
 */
import { VaultError, encryptString, decryptString } from './encstring.js';
import { parseUri } from './match.js';

export const HISTORY_MAX = 5;
export const FIELD_TEXT = 0;
export const FIELD_HIDDEN = 1;

/** Felder der Antwort, die in keiner Anfrage stehen (der Server setzt sie selbst oder die Adresse nennt sie). */
const RESPONSE_ONLY = ['object', 'id', 'revisionDate', 'creationDate', 'deletedDate', 'edit', 'viewPassword', 'permissions', 'collectionIds', 'organizationUseTotp', 'attachments'];

const text = (v) => (v === null || v === undefined ? '' : String(v));

/** Eine leere Adresse ist keine Adresse (wird weggelassen); sonst muss sie sich zerlegen lassen (match.js) und darf kein Leerzeichen enthalten. */
export function validUri(u) {
  const t = text(u).trim();
  return t === '' || (!/\s/.test(t) && parseUri(t) !== null);
}

/** Prueft das Formular und sagt jedes falsche Feld auf einmal: `{ok, errors: {name?, uris?: {<Zeile>: code}}}` (Codes `name_required`, `uri_invalid`). */
export function validateEdit(model) {
  const errors = {};
  if (text(model.name).trim() === '') errors.name = 'name_required';
  (model.uris ?? []).forEach((u, i) => { if (!validUri(u.uri)) (errors.uris ??= {})[i] = 'uri_invalid'; });
  return { ok: Object.keys(errors).length === 0, errors };
}

const canonical = (m) => JSON.stringify([
  text(m.name), text(m.notes), text(m.username), text(m.password), text(m.totp),
  (m.uris ?? []).map((u) => [u.src ?? null, text(u.uri)]),
  (m.fields ?? []).map((f) => [f.src ?? null, text(f.name), text(f.value), f.type ?? 0]),
]);

/** Hat die Person etwas geaendert? */
export const isDirty = (original, edited) => canonical(original) !== canonical(edited);

/**
 * Baut die Anfrage. `raw` die Antwort von sync, `original` das Modell beim Beginn (Vault.beginEdit), `edited` das Modell des Formulars, `key` der
 * Schluessel des Eintrags. Rueckgabe `{body, seals}`; `seals` sind alle neuen Verschluesselungen mit ihrem Klartext fuer `selfCheck`.
 * `deps.now` (ms) oder `now` fuer Datumswerte.
 */
export async function buildEditRequest({ raw, original, edited, key, deps, now = Date.now() }) {
  const seals = [];
  const seal = async (plain) => {
    if (plain === null || plain === undefined || plain === '') return null;
    const enc = await encryptString(plain, key, deps);
    seals.push([enc, plain]);
    return enc;
  };
  const changed = (a, b) => text(a) !== text(b);
  const when = new Date(now).toISOString();

  const body = structuredClone(raw);
  for (const k of RESPONSE_ONLY) delete body[k];
  body.lastKnownRevisionDate = raw.revisionDate ?? null;

  if (changed(edited.name, original.name)) body.name = await seal(text(edited.name).trim());
  if (changed(edited.notes, original.notes)) body.notes = (await seal(text(edited.notes))) ?? null;

  let oldPassword = null;
  if (raw.type === 1) {
    const login = body.login = { ...(raw.login ?? {}) };
    if (changed(edited.username, original.username)) login.username = await seal(text(edited.username).trim());
    if (changed(edited.password, original.password)) {
      login.password = await seal(text(edited.password));
      login.passwordRevisionDate = when;
      oldPassword = text(original.password);
    }
    if (changed(edited.totp, original.totp)) login.totp = await seal(text(edited.totp).trim());

    // Adressen: jede bleibt, was sie war (auch ihre Treffer-Art), ausser ihr Text wurde geaendert; eine neue hat keine Treffer-Art
    const byRow = new Map(edited.uris.filter((u) => u.src !== null && u.src !== undefined).map((u) => [u.src, u]));
    const seen = new Map(original.uris.map((u) => [u.src, u]));
    const uris = [];
    for (const [src, old] of (raw.login?.uris ?? []).entries()) {
      if (!seen.has(src)) continue;                                   // war leer, wird nicht mehr geschrieben
      const row = byRow.get(src);
      if (!row || text(row.uri).trim() === '') continue;              // entfernt
      if (text(row.uri) === seen.get(src).uri) uris.push(old);
      else uris.push({ ...old, uri: await seal(text(row.uri).trim()), uriChecksum: null });
    }
    for (const u of edited.uris) {
      if (u.src !== null && u.src !== undefined) continue;
      if (text(u.uri).trim() === '') continue;
      uris.push({ uri: await seal(text(u.uri).trim()), match: null, uriChecksum: null });
    }
    login.uris = uris;
  }

  // Eigene Felder: Text und versteckt aus dem Formular, die anderen (Ja/Nein, verknuepft) bleiben unberuehrt an ihrem Platz
  if (raw.fields || edited.fields.length) {
    const editable = new Map(original.fields.map((f) => [f.src, f]));
    const byRow = new Map(edited.fields.filter((f) => f.src !== null && f.src !== undefined).map((f) => [f.src, f]));
    const fields = [];
    for (const [src, old] of (raw.fields ?? []).entries()) {
      if (!editable.has(src)) { fields.push(old); continue; }
      const row = byRow.get(src);
      if (!row || (text(row.name) === '' && text(row.value) === '')) continue;
      const was = editable.get(src);
      if (text(row.name) === was.name && text(row.value) === was.value) { fields.push(old); continue; }
      fields.push({ ...old, name: await seal(text(row.name)), value: await seal(text(row.value)) });
    }
    for (const f of edited.fields) {
      if (f.src !== null && f.src !== undefined) continue;
      if (text(f.name) === '' && text(f.value) === '') continue;
      fields.push({ name: await seal(text(f.name)), value: await seal(text(f.value)), type: f.type === FIELD_HIDDEN ? FIELD_HIDDEN : FIELD_TEXT, linkedId: null });
    }
    body.fields = fields.length ? fields : null;
  }

  // Passwort-Verlauf wie Bitwarden: das alte Passwort vorn, jetzt als Zeitpunkt, hoechstens 5
  if (oldPassword) {
    const history = [{ password: await seal(oldPassword), lastUsedDate: when }, ...(raw.passwordHistory ?? [])];
    body.passwordHistory = history.slice(0, HISTORY_MAX);
  }
  return { body, seals };
}

/**
 * Liest jede neue Verschluesselung noch einmal und vergleicht mit dem, was eingegeben wurde. Stimmt etwas nicht, wirft sie `vault.edit_selfcheck`
 * und es wird nichts gesendet (kein Klartext im Fehler).
 */
export async function selfCheck(seals, key, deps) {
  for (const [enc, plain] of seals) {
    let back;
    try { back = await decryptString(enc, key, deps); } catch { throw new VaultError('vault.edit_selfcheck', 'unreadable'); }
    if (back !== plain) throw new VaultError('vault.edit_selfcheck', 'different');
  }
}
