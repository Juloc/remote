/**
 * Vault on the phone: the pure parts, no DOM (node test: tests/frontend/vault/phone.test.mjs).
 *  - isPhone: which interface a device gets (the pills above the keyboard) and which the popover.
 *  - stripBottom: where the row of pills sits (on the soft keyboard when it is open, else on the lower edge of the picture).
 *  - looksLikePasswordPrompt: whether the line the cursor is on is a question for a password (the terminal then brings the pills up by itself).
 *  - pinAfter: what a key of the PIN pad does to the digits typed so far.
 */

/** The phone interface: a narrow screen (600 px or less) or a coarse primary pointer (a finger). `media` is what matchMedia says for MEDIA_QUERY. */
export const MEDIA_QUERY = '(max-width: 600px), (pointer: coarse)';
export const isPhone = (media) => !!media?.matches;

/** The height of the row of pills (a pill is 32 px, the row has 6 px above and below). */
export const STRIP_HEIGHT = 44;
/** A visual viewport shorter than the layout viewport by more than this is a soft keyboard (an address bar that slides away is far less). */
export const KEYBOARD_MIN = 120;

/**
 * The distance of the row's lower edge from the lower edge of the layout viewport (CSS `bottom` of a fixed element).
 * `vv`: the visual viewport ({ height, offsetTop }); `layoutHeight`: the height of the layout viewport; `stageBottom`: where the picture (or the terminal) ends, in viewport coordinates.
 * Keyboard open: the row sits on the keyboard (the lower edge of the visual viewport). Closed: on the lower edge of the picture, over the key rows, never below the visible part. The row always stays
 * inside the visible part, however short it is.
 */
export function stripBottom({ layoutHeight, vv, stageBottom }) {
  const vvBottom = (vv?.offsetTop ?? 0) + (vv?.height ?? layoutHeight);
  const keyboard = layoutHeight - vvBottom > KEYBOARD_MIN;
  let y = keyboard || !Number.isFinite(stageBottom) ? vvBottom : Math.min(stageBottom, vvBottom);
  y = Math.max(y, (vv?.offsetTop ?? 0) + STRIP_HEIGHT);
  return { bottom: Math.max(0, Math.round(layoutHeight - y)), keyboard, maxHeight: Math.max(0, Math.round((vv?.height ?? layoutHeight))) };
}

const WORDS = '(?:password|passwort|kennwort|passphrase|passcode|pass phrase)';
// "Password:", "admin@host's password:", "[sudo] password for user:", "Passwort für user:", "Enter passphrase for key '/x/id_ed25519':", "Kennwort:"
const ENDINGS = [
  new RegExp(`${WORDS}\\s*:\\s*$`, 'i'),
  new RegExp(`${WORDS}\\s+(?:for|für|fuer|von)\\s+[^\\s:]{1,64}\\s*:\\s*$`, 'i'),
  new RegExp(`${WORDS}\\s+(?:for|für|fuer)\\s+.{1,160}:\\s*$`, 'i'),
  /\bpin\s*:\s*$/i,
];

/**
 * True when `line` (the text of the line before the cursor) asks for a password: it ends with the question and nothing after it. The text is only looked at here, never kept or logged.
 * A line that is long (a program's output, not a prompt) is not taken.
 */
export function looksLikePasswordPrompt(line) {
  if (typeof line !== 'string') return false;
  const text = line.replace(/[\s ]+$/u, '');
  if (!text || text.length > 200) return false;
  return ENDINGS.some((re) => re.test(text));
}

/** The digits of the PIN after a key: a digit is added (at most 8), 'back' removes the last, 'clear' empties. */
export function pinAfter(digits, key) {
  if (key === 'clear') return '';
  if (key === 'back') return digits.slice(0, -1);
  return /^\d$/.test(key) && digits.length < 8 ? digits + key : digits;
}
