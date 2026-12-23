/* =====================================================================
 * Follows the password questions of one terminal (docs/DECISIONS.md 43), without a DOM (tests/frontend/vault/prompt-watch.test.mjs). A wrong password brings the same question again, often in one burst:
 * it is a new question of the same command (again), not a new command, so a suggestion closed by its cross stays closed. The command is over when the line shows something else.
 * Only yes or no is kept, never the text of a line.
 * ===================================================================== */
/** What may stand on the line between a wrong password and the next question. */
const RETRY = /sorry, try again|please try again|try again\.?$|erneut versuchen|noch einmal versuchen|nochmal(?: versuchen)?|permission denied/i;

/** @param {{prompt: () => void, again: () => void, answered: () => void, over: () => void}} o */
export function createPromptWatch(o) {
  let on = false, entered = false;
  const over = () => { if (on) o.over(); on = false; entered = false; };
  return {
    /** Enter went to the shell. The next question seen after it is a new one (the shell moves to a new line at once; inside tmux the line number would say nothing). */
    entered() { if (on) entered = true; },
    /** asks: the cursor's line asks for a password; line: its text. */
    check({ asks, line = '' }) {
      if (asks) {
        if (!on) { on = true; entered = false; o.prompt(); } else if (entered) { entered = false; o.again(); }
        return;
      }
      if (!on) return;
      if (entered && (!line.trim() || RETRY.test(line))) o.answered(); else over();
    },
    reset: over,
  };
}
