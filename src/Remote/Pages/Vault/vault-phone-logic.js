/**
 * Vault on the phone: the pure parts, no DOM (node test: tests/frontend/vault/phone.test.mjs).
 *  - isPhone: which sizes a device gets (a sheet with touch sizes, or the panel).
 *  - floatBottom: where the suggestion over the picture sits (on the soft keyboard when it is open, else on the lower edge of the picture).
 *  - looksLikePasswordPrompt: whether the line the cursor is on is a question for a password (the terminal then brings the suggestion up).
 *  - pinAfter: what a key of the PIN pad does to the digits typed so far.
 */

/** The phone interface: a narrow screen (600 px or less) or a coarse primary pointer (a finger). `media` is what matchMedia says for MEDIA_QUERY. */
export const MEDIA_QUERY = '(max-width: 600px), (pointer: coarse)';
export const isPhone = (media) => !!media?.matches;

/** The room the suggestion needs (a button of 44 px and its padding). */
export const FLOAT_HEIGHT = 58;
/** A visual viewport shorter than the layout viewport by more than this is a soft keyboard (an address bar that slides away is far less). */
export const KEYBOARD_MIN = 120;

/**
 * The distance of the suggestion's lower edge from the lower edge of the layout viewport (CSS `bottom` of a fixed element).
 * `vv`: the visual viewport ({ height, offsetTop }); `layoutHeight`: the height of the layout viewport; `stageBottom`: where the picture (or the terminal) ends, in viewport coordinates.
 * Keyboard open: it sits on the keyboard (the lower edge of the visual viewport). Closed: on the lower edge of the picture, over the key rows, never below the visible part. It always stays
 * inside the visible part, however short it is.
 */
export function floatBottom({ layoutHeight, vv, stageBottom }) {
  const vvBottom = (vv?.offsetTop ?? 0) + (vv?.height ?? layoutHeight);
  const keyboard = layoutHeight - vvBottom > KEYBOARD_MIN;
  let y = keyboard || !Number.isFinite(stageBottom) ? vvBottom : Math.min(stageBottom, vvBottom);
  y = Math.max(y, (vv?.offsetTop ?? 0) + FLOAT_HEIGHT);
  return { bottom: Math.max(0, Math.round(layoutHeight - y)), keyboard, maxHeight: Math.max(0, Math.round((vv?.height ?? layoutHeight))) };
}

const WORDS = '(?:password|passwort|kennwort|passphrase|passcode|pass phrase)';
// "Password:", "admin@host's password:", "[sudo] password for user:", "Passwort für user:", "Enter passphrase for key '/x/id_ed25519':", "Kennwort:"
const ENDINGS = [
  new RegExp(`${WORDS}(?:\\s+again)?\\s*:\\s*$`, 'i'),
  // "Enter passphrase (empty for no passphrase):"
  new RegExp(`${WORDS}\\s*\\([^)]{0,60}\\)\\s*:\\s*$`, 'i'),
  // "Geben Sie ein neues Passwort ein:", "Neues Kennwort eingeben:"
  /\b(?:passwort|kennwort)\b.{0,60}\bein(?:geben)?\s*:\s*$/i,
  new RegExp(`${WORDS}\\s+(?:for|für|fuer|von)\\s+[^\\s:]{1,64}\\s*:\\s*$`, 'i'),
  new RegExp(`${WORDS}\\s+(?:for|für|fuer)\\s+.{1,160}:\\s*$`, 'i'),
  /\bpin\s*:\s*$/i,
];
/** A line of a log or an error message that happens to end like a question. */
const NOT_A_PROMPT = /^\s*(?:\[?\d{4}-\d\d-\d\d|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\s+\d+\s+\d\d:\d\d)|\b(?:failed|invalid|error|warn|warning|debug)\b/i;

/**
 * True when `line` (the text of the line before the cursor) asks for a password: it ends with the question and nothing after it. The text is only looked at here, never kept or logged.
 * A line that is long (a program's output, not a prompt) is not taken.
 */
export function looksLikePasswordPrompt(line) {
  if (typeof line !== 'string') return false;
  const text = line.replace(/[\s ]+$/u, '');
  if (!text || text.length > 200 || NOT_A_PROMPT.test(text)) return false;
  return ENDINGS.some((re) => re.test(text));
}

/**
 * The same question asked of a terminal: on the alternate screen (an editor, a pager) a line with text below it is part of a document, not a prompt. A terminal inside tmux is on the alternate screen
 * too: there nothing stands below a prompt but the status bar (`textBelow` does not count the last row).
 */
export const asksPassword = ({ line, alternate = false, textBelow = false }) => !(alternate && textBelow) && looksLikePasswordPrompt(line);

/** The digits of the PIN after a key: a digit is added (at most 8), 'back' removes the last, 'clear' empties. */
export function pinAfter(digits, key) {
  if (key === 'clear') return '';
  if (key === 'back') return digits.slice(0, -1);
  return /^\d$/.test(key) && digits.length < 8 ? digits + key : digits;
}
