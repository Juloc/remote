/* =====================================================================
 * The last picture of a terminal for the start page (docs/DECISIONS.md 51, the owner's approved drawing): the last lines that hold something, drawn small in the colours of the terminal. Drawn from the text of the terminal and not
 * from its canvas, which a browser may have emptied. Never while the shell asks for a password; what a password is typed into shows no letters anyway. still.js sends it, the server keeps it sealed.
 * Tests of the choice of lines: tests/frontend/session/term-still.test.mjs.
 * ===================================================================== */
export const COLS = 62, ROWS = 17, CELL_W = 16, CELL_H = 32;

/** The rows of the buffer that are drawn: up to `rows` lines that end with the last one that holds something (or the cursor). length: the lines of the buffer, text(i): a line, cursor: its line. */
export function lastRows({ length, text, cursor }, rows = ROWS) {
  let end = length - 1;
  while (end > cursor && !text(end).trim()) end--;
  const from = Math.max(0, end - rows + 1);
  return { from, to: end };
}

const CUBE = [0, 95, 135, 175, 215, 255];
const NAMES = ['black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white', 'brightBlack', 'brightRed', 'brightGreen', 'brightYellow', 'brightBlue', 'brightMagenta', 'brightCyan', 'brightWhite'];
/** A colour number of a terminal as CSS: the theme's sixteen, the cube, the greys. */
export function colourOfIndex(i, theme) {
  if (i < 16) return theme[NAMES[i]] || theme.foreground;
  if (i < 232) { const n = i - 16; return `rgb(${CUBE[Math.floor(n / 36)]} ${CUBE[Math.floor(n / 6) % 6]} ${CUBE[n % 6]})`; }
  const g = 8 + (i - 232) * 10; return `rgb(${g} ${g} ${g})`;
}

/** The picture as a canvas, or null when there is nothing yet. term: xterm.js. */
export function drawTerminal(term, theme, make = () => document.createElement('canvas')) {
  const buf = term?.buffer?.active; if (!buf || !buf.length) return null;
  const { from, to } = lastRows({ length: buf.length, text: (i) => buf.getLine(i)?.translateToString(true) || '', cursor: buf.baseY + buf.cursorY });
  if (to === from && !(buf.getLine(from)?.translateToString(true) || '').trim()) return null;
  const canvas = make(); canvas.width = COLS * CELL_W; canvas.height = ROWS * CELL_H;
  const g = canvas.getContext('2d'); g.fillStyle = theme.background; g.fillRect(0, 0, canvas.width, canvas.height);
  g.textBaseline = 'middle';
  for (let y = from; y <= to; y++) {
    const line = buf.getLine(y); if (!line) continue;
    for (let x = 0; x < Math.min(COLS - 1, line.length); x++) {
      const cell = line.getCell(x), chars = cell?.getChars(); if (!chars || chars === ' ') continue;
      const c = cell.getFgColor();
      g.fillStyle = cell.isFgRGB() ? '#' + c.toString(16).padStart(6, '0') : cell.isFgPalette() ? colourOfIndex(c, theme) : theme.foreground;
      g.font = `${cell.isBold() ? '700 ' : ''}26px ui-monospace, "DejaVu Sans Mono", monospace`;
      g.fillText(chars, (x + 0.5) * CELL_W, (y - from + 0.55) * CELL_H);
    }
  }
  return canvas;
}
