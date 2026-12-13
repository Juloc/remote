/* =====================================================================
 * Programm-Sitzungen: reine Logik ohne DOM, getestet in tests/frontend/session/terminal-programs.test.mjs.
 * Eine SSH-Verbindung startet die Shell ('shell'), Claude Code ('claude'), Codex ('codex') oder einen eigenen Befehl ('custom').
 * Hier: das Programm einer Verbindung und die Texte zu den Hinweisen des Servers.
 * ===================================================================== */
import { tk } from './i18n.js';

export const PROGRAMS = ['shell', 'claude', 'codex', 'custom'];

/** Das Programm einer Verbindung (alles Unbekannte oder Fehlende ist die Shell; Desktops haben keins). */
export const programOf = (c) => (c && c.kind === 'ssh' && PROGRAMS.includes(c.program) ? c.program : 'shell');
export const isAssistant = (c) => ASSISTANTS.includes(programOf(c));

/* ---------- Hinweise des Servers (Nachricht "Bereit", Feld notice) ---------- */
const NOTICE_KEYS = {
  'program-missing': tk('term.noticeProgramMissing'),
  'dir-missing': tk('term.noticeDirMissing'),
  'tmux-missing': tk('term.noticeTmuxMissing'),
  'probe-failed': tk('term.noticeProbeFailed'),
};
/** Die Texte zu den Hinweisen ("a b c" oder Liste); t = Uebersetzer. conn = die Verbindung (Programm und Verzeichnis fuer die Texte). Unbekannte Codes fallen weg. */
export function noticeTexts(notice, conn, t) {
  const codes = Array.isArray(notice) ? notice : String(notice || '').split(/\s+/).filter(Boolean);
  const program = programOf(conn);
  const name = program === 'claude' ? 'claude' : program === 'codex' ? 'codex' : '';
  return codes.filter((c) => NOTICE_KEYS[c]).map((c) => t(NOTICE_KEYS[c], { program: name, dir: (conn && conn.workDir) || '' }));
}
