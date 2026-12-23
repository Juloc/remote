/* =====================================================================
 * Which layout a session page has (phone bands or computer bands), and a call when it changes (a window made narrower, a device turned): the page builds the
 * other bands on the same stage and the connection goes on. The test is the one of the vault (decision 12): a screen of 600 px or less or a coarse pointer.
 * No DOM of its own: `mq` is a MediaQueryList (or anything with `matches` and addEventListener('change')), so a test can drive it.
 * ===================================================================== */
// The query itself is MEDIA_QUERY of vault-phone-logic.js (a page of another folder, served flat: the pages import it from there).
const isPhone = (mq) => !!(mq && mq.matches);

/** Whether the person has a mouse and so a keyboard: a narrow window of a computer has the bands of a phone, but its keys go to the machine at once; only on a real phone a focus would open the keyboard of the screen. */
export const hasKeys = (win = window) => { try { return !win.matchMedia('(pointer: coarse)').matches; } catch { return true; } };

/** In the phone view of the JulOS desk (its name for the frames, base PhoneBack.js) Back belongs to the shell: the session never holds it, also when the "phone" is a narrow window with a mouse. */
export const inPhoneShell = (win = window) => win.name === 'b-phone-shell';

/** A narrow window on the desk of a computer keeps the bar of a computer: its menus stand in the title bar, which folds to signs, and the row of keys of a phone would be a second set. */
export const layoutQueryOf = (query, inDesk, win = window) => (inDesk && !inPhoneShell(win) && hasKeys(win) ? '(pointer: coarse)' : query);

/**
 * @param {object} mq  a MediaQueryList of MEDIA_QUERY (vault-phone-logic.js)
 * @param {(phone: boolean) => void} onChange  called only when the answer to "is this a phone?" really changed
 * @returns {{ phone: () => boolean, stop: () => void }}
 */
export function followLayout(mq, onChange) {
  let phone = isPhone(mq);
  const handler = () => {
    const next = isPhone(mq);
    if (next === phone) return;
    phone = next;
    onChange(next);
  };
  if (mq.addEventListener) mq.addEventListener('change', handler); else if (mq.addListener) mq.addListener(handler);
  return {
    phone: () => phone,
    stop() { if (mq.removeEventListener) mq.removeEventListener('change', handler); else if (mq.removeListener) mq.removeListener(handler); },
  };
}
