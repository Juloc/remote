/**
 * Vault: the pure parts of the interface, no DOM (node test: tests/frontend/vault/ui-logic.test.mjs): which entries stand where, which one is unfolded, when the suggestion over the picture shows and goes,
 * which way of unlocking a locked vault opens with and the keys of the PIN pad.
 */

/** The keys of the PIN pad, row by row; '' is an empty place, 'back' deletes the last digit. */
export const PIN_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'back'];
/** 4: PINs set before 6 digits were required still work (decision 9). */
export const PIN_MIN = 4;
export const PIN_MAX = 8;

/** Letter, number and a space of the code in the middle: "482913" -> "482 913". */
export const spaced = (code) => (code.length === 6 ? code.slice(0, 3) + ' ' + code.slice(3) : code);

const haystack = (i) => [i.name, i.login?.username, ...(i.login?.uris ?? []).map((u) => u.uri)].filter(Boolean).join('\n').toLowerCase();

/**
 * The two lists: what fits the connection (the order of match.js) and everything else; the search narrows both. Notes and entries without a password are in "rest". Deleted entries are in none.
 * @returns {{fitting: {item: any, hit: any}[], rest: {item: any}[], total: number}} total: how many entries there are at all, searched or not
 */
export function sections(items, hits, query = '') {
  const q = query.trim().toLowerCase();
  const found = (i) => !i.deletedDate && (!q || haystack(i).includes(q));
  const fit = new Set(hits.map((h) => h.item.id));
  return {
    fitting: hits.filter((h) => found(h.item)).map((h) => ({ item: h.item, hit: h })),
    rest: items.filter((i) => !fit.has(i.id) && found(i)).map((item) => ({ item })),
    total: items.filter((i) => !i.deletedDate).length,
  };
}

/** The one unfolded entry. `choice` is what the person did: undefined nothing yet (the first fitting one is open), null all folded, else the id. */
export const unfoldedId = (choice, fitting) => (choice === undefined ? fitting[0]?.item.id ?? null : choice);
/** A press on the header of `id` while `open` is unfolded. */
export const pressed = (open, id) => (open === id ? null : id);

/** A locked vault opens with the PIN pad or the fingerprint when one of them is set up, else with the master password. */
export const unlockMode = ({ pin, biometric }) => (pin || biometric ? 'quick' : 'master');

/**
 * The suggestion over the picture. It comes when something asks for a password (`prompt`), and goes when the line no longer asks (`over`), when the password was typed (`answered`) or by its cross (`dismiss`);
 * after the last two the same question does not bring it back; a second question of the same command (`again`) brings it back after a password, not after the cross.
 */
export function createSuggestion() {
  let asking = false, done = false, closed = false;
  const gone = () => done || closed;
  return {
    prompt() { if (asking) return; asking = true; done = false; closed = false; },
    /** The same command asks again (a wrong password): the suggestion comes back, unless its cross was pressed. */
    again() { if (!asking) this.prompt(); else done = false; },
    over() { asking = false; done = false; closed = false; },
    answered() { if (asking) done = true; },
    dismiss() { closed = true; },
    asking: () => asking && !gone(),
    /** What shows: null nothing, {locked: true} "unlock the vault", else the fitting entries (never an empty list). `ready`: the vault has looked for its stored session. */
    view({ ready, unlocked, hits }) {
      if (!asking || gone() || !ready) return null;
      if (!unlocked) return { locked: true };
      return hits.length ? { locked: false, hits } : null;
    },
  };
}
