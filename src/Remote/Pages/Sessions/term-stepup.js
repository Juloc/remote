/* =====================================================================
 * The step-up of a terminal upload (AUTH-15, docs/PARITY-0.37.md "Terminal upload with second-factor approval"): putting a file on a host needs the person to confirm it is them within the last five minutes. The server decides; this module only
 * walks the person through it. The service /api/remote/terminal-upload declares the step-up, so it answers "stepup.needed" (403) until the person pressed the one button of the base's confirm page (/confirm?purpose=terminal.upload); the confirm
 * page opens in a new tab, so the terminal and its connection stay where they are. The relay asks base again at every file, so skipping this changes nothing: the file is refused with "stepup".
 * The browser parts (the call, the two sheets, the new tab) are given in; tests: tests/frontend/session/term-stepup.test.mjs.
 * ===================================================================== */

export const PURPOSE = 'terminal.upload';
/** The address of the base's confirm page for the step; the person comes back to the connections list in that tab, which they close. */
export const CONFIRM_URL = '/confirm?purpose=' + encodeURIComponent(PURPOSE) + '&next=' + encodeURIComponent('/connections');
export const NEEDED = 'stepup.needed', OFF = 'session.upload_off';

/**
 * Makes sure the person's confirmation stands. Returns 'ok' (go on), 'off' (the administrator's switch is off), 'cancelled' (the person did not want to confirm) or 'failed' (the server said something else; say() told).
 * @param {{call: () => Promise<{ok: boolean, status?: number, data?: any}>, ask: () => Promise<boolean>, open: (url: string) => void, done: () => Promise<boolean>, say: (key: string) => void, tries?: number}} o
 *   call: asks the service; ask: "confirm now?" (the person says yes or no); open: opens the confirm page in a new tab; done: "I pressed it, continue" (yes) or cancel (no).
 */
export async function proveStepUp(o) {
  const tries = o.tries || 3;
  for (let i = 0; i < tries; i++) {
    const r = await o.call();
    if (r && r.ok) return 'ok';
    const code = r && r.data && r.data.error;
    if (code === OFF) return 'off';
    if (code !== NEEDED) { o.say('failed'); return 'failed'; }
    if (!(await o.ask())) return 'cancelled';
    o.open(CONFIRM_URL);
    if (!(await o.done())) return 'cancelled';
  }
  o.say('failed');                    // asked and confirmed several times, and the server still wants a proof: do not loop on
  return 'failed';
}
