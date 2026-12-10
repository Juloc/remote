/**
 * Vault: die Attribute der Eingabefelder, die kein Passwortmanager und kein Browser fuer die Seite von Remote speichern oder ausfuellen soll
 * (reine Daten und eine Funktion, kein DOM ausser dem uebergebenen Feld; Test: tests/frontend/vault/fields.test.mjs).
 *
 * Das Masterpasswort des Tresors gehoert nicht in den Passwortspeicher des Browsers (er wuerde es fuer Remote anbieten, ein falsches Ziel):
 * `autocomplete="current-password"` ist darum auch hier falsch, `off` zusammen mit einem Namen und einer Id, die nicht "password" heissen,
 * und den Marken, die 1Password (`data-1p-ignore`) und LastPass (`data-lpignore`) lesen. GRENZE: Chrome kann das Speichern trotz `off` anbieten
 * (es beachtet `off` bei Passwortfeldern nicht immer); in einem echten Browser nicht geprueft (docs/STATE.md).
 */
export const MASTER_FIELD = { name: 'vt-master', id: 'vt-master' };

export const NO_SAVE_ATTRS = { autocomplete: 'off', 'data-1p-ignore': '', 'data-lpignore': 'true' };

/** Setzt die Attribute am Feld; gibt das Feld zurueck. */
export function noSave(input) {
  for (const [name, value] of Object.entries(NO_SAVE_ATTRS)) input.setAttribute(name, value);
  return input;
}
