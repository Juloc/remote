/* =====================================================================
 * Anmeldung in der Sitzung, Seite des Browsers: wann der Server die Anmeldung am Ziel ablehnt (Fehlercode 769) oder die Anmeldedaten
 * verlangt (770), fragt die Sitzung neu nach Benutzer, Passwort und Domaene und verbindet mit einem neuen Ticket, ohne dass das Fenster
 * der Sitzung verloren geht. Hier nur die Entscheidungen, reine Logik ohne DOM; die Eingabe liest loginForm in session-core.js.
 *
 * Das Passwort bleibt im Speicher der Sitzung (wie das beim ersten Verbinden getippte), es wird nirgends gespeichert und nie geloggt.
 * ===================================================================== */

import { t } from './i18n.js';

export const LOGIN_REJECTED = 769, LOGIN_MISSING = 770, NAME_MISSING = 771, NAME_REJECTED = 772;

/** Wie oft nach dem ersten Fehlschlag neu eingegeben werden darf. */
export const MAX_LOGIN_TRIES = 3;

/** Ist der Fehlercode des Servers eine Sache der Anmeldedaten (abgelehnt oder fehlend)? */
export const isLoginError = (code) => [LOGIN_REJECTED, LOGIN_MISSING, NAME_MISSING, NAME_REJECTED].includes(code);

/** Ob der Dialog nach dem Benutzer fragt: immer, ausser bei VNC, wo ihn nur die Anmeldungen mit Benutzername (Mac, VeNCrypt Plain) brauchen. */
export const asksUser = (code, kind) => kind !== 'vnc' || code === NAME_MISSING || code === NAME_REJECTED;

/**
 * Was nach einem Anmeldefehler geschieht. tries: wie viele neue Versuche schon gemacht wurden (0 beim ersten Fehlschlag).
 * Gibt {ask: true, attempt, of, text} (Dialog zeigen) oder {ask: false, text} (aufgeben) zurueck.
 * kind 'vnc': die klassische VNC-Anmeldung kennt nur ein Passwort (keinen Benutzer), die Texte sagen das; 771/772 sind die mit Benutzername.
 */
export function loginStep(code, tries, kind) {
  const used = Math.max(0, Number(tries) || 0);
  if (used >= MAX_LOGIN_TRIES) return { ask: false, text: t('login.giveUp', { n: MAX_LOGIN_TRIES }) };
  const attempt = used + 1;
  const vnc = !asksUser(code, kind);
  const text = code === NAME_MISSING ? t('login.missingName')
    : code === LOGIN_MISSING
    ? (vnc ? t('login.missingVnc') : t('login.missing'))
    : used === 0 ? (vnc ? t('login.rejectedVnc') : t('login.rejected')) : t('login.rejectedAgain');
  return { ask: true, attempt, of: MAX_LOGIN_TRIES, text };
}
