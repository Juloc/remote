# Kept sessions

Both kinds use one list (`KeptSessions`): tokens and handles, one browser at a time, the limits and the ways a session ends. Below, first the picture, then the terminal.

What it does: a picture session (RDP or VNC) does not belong to the WebSocket. When the line drops (a phone changes network, a tab goes to the background), the session on the server lives on for a while without a browser (`ScreenRelay`): nothing is encoded, events are dropped, keys that were held are released. The browser attaches again with the session token (message 11), without a new login at the target and with a key frame at once. The list of kept sessions and the take by handle (a reload, another device of the same person) use the same path.

The limits:

- How long: `remote.keep_seconds` (default 300, at most 3600; 0 or empty turns keeping off, then the session ends with the WebSocket). Sessions that wait keep the time they began with.
- Ends for real: the person ends it (message 17), the remote machine ends it, a new connection in the same slot replaces it, the app session (cookie) that last held it signs out, or the time runs out. A signed-out app session is checked every 10 s while waiting.
- One browser at a time per session. A newer resume or take wins: the one attached (or still waiting for its turn) is told "taken" and closes. A token that was replaced answers "taken" to its owner and never takes the session back; taking it back goes through the handle with a question.
- Everything is per person: a token or handle of another person, an unknown or an ended one all get the same answer. The handle is public (it appears in the list); the token is not.
- The per-person limit is `remote.max_sessions` (default 8); the whole server is capped by the relay's slot count (16).

Decision: the session is kept on the server and not rebuilt, because a new login at the target would end the session that is already there (xrdp gives it to the new connection), and a phone on a changing network drops its line many times a day.

## Terminals

A plain shell (no tmux on the target) does not belong to the WebSocket either. Leaving the view (back on the phone or in the browser, the arrow of a JulOS window, a closed tab or window, a dropped line) only closes the socket; `SshRelay` goes on reading the shell into a ring and drops nothing but the oldest output. The browser attaches again with the token (`resume=`) or takes the shell by its handle from the list (`take=`, the same `kept/take` door as a picture) and gets `Ready`, the message "kept" (token, seconds, handle) and the kept output once (`FromReplay`). A shell that runs in tmux is not kept here: tmux keeps it, as before.

- The ring: 256 KB per shell, in memory only, never written or logged, cleared when the session ends. After something was dropped the replay begins at a line and switches on the modes the dropped part had set (second screen, cursor keys, bracketed paste, mouse). The browser draws it without answering the questions in it and without taking what it copied.
- After a resume the first size is asked twice (one row less, then right), so a full-screen program draws itself again.
- Ends for real: "Trennen" or "Abmelden" of the person (message 11), closing a tab of the terminal, the shell's own end, the keep time, signing out, a new shell in the same slot, the limits.
- Keep time 0: nothing is kept; the page asks before it leaves a connected terminal (the browser's back and closing the tab: the browser's own question). The JulOS window's own close button cannot ask.
- The same limits and answers as for a picture; `remote.max_sessions` counts both, at most four of a person wait without a browser (pictures and terminals together), the server holds at most 32 shells.
- Coming back to a connection, the page takes the own waiting shells by itself (several as tabs, without their split layout) and asks for one of another device. A shell somebody is looking at is not offered: opening the connection again starts a second one.
