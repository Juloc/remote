/* =====================================================================
 * Fehlermeldungen des Servers (der Text eines Fehlers, den ein Relay im Strom meldet) in der Sprache der Oberflaeche. Der Server schickt feste deutsche Texte; der Browser ordnet bekannte
 * Texte einem Schluessel zu (SERVER_TEXTS genau, SERVER_PATTERNS fuer Texte mit eingesetzten Werten). Unbekannte Texte bleiben unveraendert.
 * Der Server aendert dafuer nichts: Verhalten und Statuscodes bleiben, in Deutsch ist alles wie vorher.
 * ===================================================================== */
import { t, tk, getLang } from './i18n.js';

/** Fester Text des Servers -> Schluessel (Quellen: Error(...)-Antworten in src/JulOS.Frontend, Regelpruefungen in src/JulOS.Backend/Logic, Anmeldung, SSH- und Bildstrom-Meldungen). */
export const SERVER_TEXTS = {
  "Die Sitzung wurde auf einem anderen Gerät beendet.": "err.endedElsewhere",
  "Die Sitzung wurde am Ziel beendet.": "err.endedAtTarget",
  "Bild zu groß": "err.imageTooBig2",
  "Die Datei ist leer.": "err.fileEmpty",
  "Der Download ist nicht (mehr) bereit.": "err.downloadNotReady",
  "Das Startprogramm muss Shell, Claude Code, Codex oder ein eigener Befehl sein.": "err.progInvalid",
  "Das Arbeitsverzeichnis darf nur Buchstaben, Ziffern und . _ - / + @ % : , = enthalten (ein ~ nur am Anfang, keine Leerzeichen).": "err.workdirInvalid",
  "Der Befehl muss eine Zeile ohne Steuerzeichen sein.": "err.customInvalid",
  "Für „Eigener Befehl“ fehlt der Befehl.": "err.customMissing",
  "Der Server ist gerade ausgelastet.": "err.sshBusy",
  "Die Sitzung wurde in einem anderen Fenster oder auf einem anderen Gerät übernommen.": "err.sshTaken",
  "Die Sitzung der App ist abgelaufen.": "err.sessionExpired",
  "Der Schlüssel des Ziels hat sich geändert. Das kann ein Angriff sein oder ein neu aufgesetzter Rechner.": "err.hostKeyChanged",
  "Anmeldung am Ziel abgelehnt. Bitte Benutzername und Passwort prüfen.": "err.logonRefused",
  "Das Ziel antwortet nicht (Zeitüberschreitung).": "err.targetTimeout",
  "Das Ziel ist nicht erreichbar.": "err.targetUnreachable",
  "Diese Adresse gehört zum Server selbst oder zu seinen eigenen Netzen. Ein Administrator kann sie in den Einstellungen erlauben.": "err.ownNetwork",
  "Diese Adresse ist für Verbindungen nicht erlaubt.": "err.addressNotAllowed",
  "Die Verbindung zum Ziel ist fehlgeschlagen.": "err.connectFailed",
  "Host-Schlüssel nicht vertraut.": "err.hostKeyNotTrusted",
  "Zeitüberschreitung beim Verbinden.": "err.connectTimeout",
  "Kein Ziel.": "err.noTarget",
  "Zu viele gleichzeitige Verbindungen.": "err.tooManyConcurrent",
  "Der Bildkodierer ist auf diesem Server nicht verfügbar.": "err.encoderUnavailable",
  "Auf dem Server kann nicht abgelegt werden.": "err.clipNoStore",
  "Auf dem Server ist nicht genug Platz.": "err.clipNoSpace",
  "Die Reihenfolge der Dateien stimmt nicht.": "err.clipOrder",
  "Auf dem Server konnte nicht geschrieben werden (Platz?).": "err.clipWriteFail",
  "Die Zwischenablage nimmt das nicht an.": "err.clipRefuses",
  "Diesen Eintrag gibt es nicht (mehr).": "err.entryGone",
  "Der Download wurde nicht gestartet.": "err.downloadNotStarted",
  "Die Datei ist nicht mehr da.": "err.fileGone",
  "Die VM antwortet nicht.": "err.vmSilent",
  "Die VM hat die Datei nicht herausgegeben.": "err.vmNoFile",
  "Die VM hat die Größe nicht genannt.": "err.vmNoSize",
  "Die vorige Datei ist noch nicht beendet.": "err.prevFileOpen",
};

/** [RegExp mit Gruppen, Schluessel, [Parameternamen je Gruppe]] fuer Texte mit eingesetzten Werten */
export const SERVER_PATTERNS = [
  [/^Es sind schon (\d+) Sitzungen offen\. Schließe eine, um eine neue zu öffnen\.$/, "err.sessionLimit", ["n"]],
  [/^Die Bildübertragung ist auf diesem Server nicht verfügbar: (.*)$/, "err.streamUnavailable", ["x"]],
];

/** Der Text einer Server-Fehlermeldung in der gewaehlten Sprache; unbekannt oder Deutsch: unveraendert. */
/** Fehler, bei denen der Nutzer etwas tun kann: der naechste Schritt steht hinter dem Satz des Servers (Schluessel des Servertexts -> Schluessel des Hinweises). */
export const NEXT_STEP = {
  'err.connectFailed': tk('next.connect'), 'err.connectTimeout': tk('next.connect'),
  'err.hostKeyChanged': tk('next.hostKeyChanged'), 'err.hostKeyNotTrusted': tk('next.hostKeyNotTrusted'),
  'err.notSignedIn': tk('next.signIn'), 'err.codeInvalid': tk('next.code'),
  'err.dnsFail': tk('next.dns'), 'err.noTarget': tk('next.pickConnection'),
  'err.clipNoSpace': tk('next.space'), 'err.clipWriteFail': tk('next.space'), 'err.imageTooBig': tk('next.smaller'), 'err.imageTooBig2': tk('next.smaller'),
};
export function serverMsg(text) {
  if (typeof text !== 'string' || !text) return text;
  const key = SERVER_TEXTS[text];
  const hint = key && NEXT_STEP[key] ? ' ' + t(NEXT_STEP[key]) : '';
  if (getLang() === 'de') return text + hint;
  if (key) return (t(key) || text) + hint;
  for (const [re, k, names] of SERVER_PATTERNS) {
    const m = re.exec(text);
    if (m) { const p = {}; (names || []).forEach((n, i) => { p[n] = m[i + 1]; }); return t(k, p) || text; }
  }
  return text;
}

/**
 * The message of a failed call of the app's own doors (the JSON of the base: { error: the code, message }): the text of the code when there is one (<c>err.&lt;code&gt;</c> of the app's texts),
 * else the English message of the server, else a general one. A code is never shown raw.
 */
export function bodyMsg(body, status) {
  const code = body && typeof body.error === 'string' ? body.error : '';
  const known = code ? t('rs.err.' + code) : '';
  if (known) return known;
  const text = body && typeof body.message === 'string' ? body.message : '';
  return text || t('app.errStatus', { status: status || 0 });
}
