/* =====================================================================
 * The last https address on the terminal screen (Claude Code and Codex print a long sign-in address that wraps over several lines and cannot be copied on a phone). Pure, no DOM
 * (tests/frontend/session/terminal-url.test.mjs). Moved from the old terminal-input.js.
 * ===================================================================== */

/**
 * lines: the screen from top to bottom as { text, wrapped }; a wrapped line belongs to the one before it. Returns the last https address, or null when there is none.
 */
export function findLastUrl(lines) {
  const paras = [];
  for (const l of lines) { if (l.wrapped && paras.length) paras[paras.length - 1] += l.text; else paras.push(l.text); }
  for (let i = paras.length - 1; i >= 0; i--) {
    const m = paras[i].trimEnd().match(/https:\/\/[^\s"'<>`)\]]+/g);
    if (m) return m[m.length - 1].replace(/[.,;:]+$/, '');
  }
  return null;
}

/** The last lines of an xterm buffer as { text, wrapped } (at most `max`). */
export function bufferLines(buf, max = 400) {
  const lines = [];
  if (!buf) return lines;
  for (let i = Math.max(0, buf.length - max); i < buf.length; i++) { const ln = buf.getLine(i); if (ln) lines.push({ text: ln.translateToString(false), wrapped: ln.isWrapped }); }
  return lines;
}
