/* =====================================================================
 * What is under the pointer in one terminal (docs/DECISIONS.md 43): the menu that fits it (right click, long press, the menu key or Shift+F10) and, on a computer, a dotted line under an address or a path
 * while the pointer is over it. What is found is term-context.js, what the menu holds term-menu-model.js. Nothing is opened, copied or run without a press.
 * view: a TerminalView; view.opts.context (term-actions.js) does what needs the page: stat, servers, terminals, download, show, copyTo, pin, insert, files.
 * ===================================================================== */
import { el } from './session-core.js';
import { contextAt, readRow } from './term-context.js';
import { menuModel } from './term-menu-model.js';
import { openTermMenu } from './term-menu.js';

export function createUnder(view) {
  const term = view.term, host = view.host;
  let menu = null, hover = null, frame = 0, lastTouch = -10000;
  const marks = el('div', 'term-under'); marks.setAttribute('aria-hidden', 'true'); host.appendChild(marks);

  const getRow = (y) => readRow(term.buffer.active.getLine(y));
  const contextOf = (cell) => contextAt(getRow, cell.row, cell.col, { cwd: view.cwd });

  function inSelection(cell) {
    const s = term.hasSelection() && term.getSelectionPosition?.();
    if (!s) return false;
    const at = cell.row * term.cols + cell.col;
    return at >= s.start.y * term.cols + s.start.x && at < s.end.y * term.cols + s.end.x;
  }
  const select = (c) => term.select(c.start.col, c.start.row, (c.end.row - c.start.row) * term.cols + c.end.col - c.start.col);

  const close = () => { menu?.close(); menu = null; };

  /** The menu for a cell, at a point of the page. keyboard: the focus goes into it. touch: it stays where it was. */
  function open(cell, x, y, { keyboard = false, found } = {}) {
    close(); unmark();
    const context = view.opts.context || {};
    const ctx = found !== undefined ? found : (inSelection(cell) ? null : contextOf(cell));
    const selected = term.hasSelection() ? term.getSelection() : '';
    const target = ctx ? { type: ctx.kind, value: ctx.value, name: ctx.name, path: ctx.path, sure: ctx.sure, stat: undefined }
      : selected ? { type: 'text', value: selected } : { type: 'none' };
    const state = { target, selection: !!selected, servers: [], terminals: [] };
    // a path that is not there goes; a word that may be a name is only shown as one once the server says it is there: until then, and after a no, the menu is what it would be without it
    const without = selected ? { type: 'text', value: selected } : { type: 'none' };
    const model = () => menuModel(target.type === 'path' && !target.stat && (target.stat === null || !target.sure) ? { ...state, target: without } : state);
    const mine = openTermMenu({
      host, x, y, model: model(), focus: keyboard || matchMedia('(pointer: fine)').matches,
      run: (row) => run(row, state, ctx),
      onClose: (focusBack) => { if (menu === mine) menu = null; if (focusBack) view.focusInput(); },
    });
    menu = mine;
    const redraw = () => mine.update(model());
    if (target.type === 'path') {
      Promise.resolve(context.stat?.(target.path) ?? null).catch(() => null).then((stat) => { target.stat = stat; redraw(); });
      context.servers?.().then((list) => { state.servers = list; redraw(); }, () => {});
    }
    if (selected) context.terminals?.().then((list) => { state.terminals = list; redraw(); }, () => {});
  }

  function run(row, state, ctx) {
    const context = view.opts.context || {}, target = state.target;
    const marked = view.getSelection() || target.value;
    const back = () => view.focus();
    switch (row.id) {
      case 'paste': return view.pasteFromClipboard();
      case 'pasteFile': return view.pickFiles();
      case 'search': return view.openSearch();
      case 'selectAll': term.selectAll(); return back();
      case 'copy': return view.copy().then(back);
      case 'copyPath': return view.copyText(target.stat?.abs || target.value).then(back);
      case 'copyLink': return view.copyText(target.value).then(back);
      case 'open': if (ctx?.kind === 'url') window.open(target.value, '_blank', 'noopener,noreferrer'); return back();
      case 'download': return target.stat && context.download?.(target);
      case 'show': return target.stat && context.show?.(target);
      case 'copyTo': return target.stat && context.copyTo?.(row.arg, target);
      case 'pin': context.pin?.(marked); return back();
      case 'insert': context.insert?.(row.arg, marked); return back();
      case 'files': return context.files?.();
      default: return undefined;
    }
  }

  /* ---------- the dotted line under the pointer (a computer) ---------- */
  function unmark() { hover = null; marks.replaceChildren(); term.element?.classList.remove('under-link'); }
  function mark(ctx, cell) {
    const screen = host.querySelector('.xterm-screen').getBoundingClientRect(), base = host.getBoundingClientRect();
    const top = term.buffer.active.viewportY, lines = [];
    for (let row = ctx.start.row; row <= ctx.end.row; row++) {
      if (row < top || row >= top + term.rows) continue;
      const from = row === ctx.start.row ? ctx.start.col : 0, to = row === ctx.end.row ? ctx.end.col : term.cols;
      const line = el('span');
      line.style.left = screen.left - base.left + from * cell.cw + 'px';
      line.style.width = (to - from) * cell.cw + 'px';
      line.style.top = screen.top - base.top + (row - top + 1) * cell.ch - 2 + 'px';
      lines.push(line);
    }
    marks.replaceChildren(...lines);
    term.element?.classList.add('under-link');
  }
  function look(x, y) {
    frame = 0;
    if (menu || view.destroyed || !host.querySelector('.xterm-screen')) return;
    const cell = view._cellAt(x, y), ctx = contextOf(cell);
    if (!ctx?.sure) return unmark();
    const key = `${ctx.start.row}:${ctx.start.col}:${ctx.end.row}:${ctx.end.col}`;
    if (key !== hover) { hover = key; mark(ctx, cell); }
  }
  host.addEventListener('mousemove', (e) => {
    if (e.buttons || frame || !matchMedia('(pointer: fine)').matches || e.target.closest('.term-menu, .term-dialog, .term-search')) return;
    frame = requestAnimationFrame(() => look(e.clientX, e.clientY));
  });
  host.addEventListener('mouseleave', unmark);
  host.addEventListener('mousedown', unmark, true);
  term.onScroll(unmark);
  term.onWriteParsed(() => { if (hover !== null) unmark(); });

  host.addEventListener('touchstart', () => { lastTouch = performance.now(); }, { passive: true, capture: true });
  host.addEventListener('touchend', () => { lastTouch = performance.now(); }, { passive: true, capture: true });
  host.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    // some phones send this for a long press too: that menu comes when the finger is lifted
    if (performance.now() - lastTouch < 1200 || e.target.closest('.term-menu')) return;
    open(view._cellAt(e.clientX, e.clientY), e.clientX, e.clientY);
  });

  return {
    close,
    isOpen: () => !!menu,
    /** A long press that ended: `dragged` marked a text, else what is under the point counts. */
    press(x, y, { dragged = false } = {}) {
      const cell = view._cellAt(x, y);
      if (dragged) return open(cell, x, y, { found: null });
      const ctx = contextOf(cell);
      if (ctx) select(ctx);
      return open(cell, x, y, { found: ctx });
    },
    /** The menu key or Shift+F10: for the marked text, else for what the cursor stands behind. */
    atCursor() {
      const b = term.buffer.active, screen = host.querySelector('.xterm-screen').getBoundingClientRect();
      const row = b.baseY + b.cursorY, col = Math.max(0, b.cursorX - 1);
      const x = screen.left + (b.cursorX * screen.width) / term.cols, y = screen.top + ((row - b.viewportY + 1) * screen.height) / term.rows;
      open({ row, col }, x, y, { keyboard: true, found: term.hasSelection() ? null : contextOf({ row, col }) });
    },
    dispose() { close(); cancelAnimationFrame(frame); marks.remove(); },
  };
}
