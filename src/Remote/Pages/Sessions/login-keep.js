/* =====================================================================
 * A typed login (a connection that asks each time) is spent when the ticket is made: the server holds it from then on. When that ticket ends in the question
 * about a certificate (codes 800 and 801), "Trust" makes a new ticket, and the person must not type the password a second time: the spent login is kept
 * until the connection is up or the person cancels, and handed back for the new ticket. Memory only, one object, nothing written anywhere.
 * ===================================================================== */
export function createLoginKeeper() {
  let held = null;
  return {
    /** The ticket was made with this login: remember it and return the login without its password. */
    spend(login) { held = { ...login }; return { ...login, password: undefined }; },
    /** The ticket ended in a certificate question: the login with its password again (the given one when nothing is held). */
    restore(login) { return held ? { ...held } : login; },
    /** The connection is up, the person cancelled, or the ticket ended otherwise: forget it. */
    clear() { held = null; },
    isHeld: () => held !== null,
  };
}
