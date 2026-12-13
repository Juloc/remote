# Kept sessions

What it does: a picture session (RDP or VNC) does not belong to the WebSocket. When the line drops (a phone changes network, a tab goes to the background), the session on the server lives on for a while without a browser (`ScreenRelay`): nothing is encoded, events are dropped, keys that were held are released. The browser attaches again with the session token (message 11), without a new login at the target and with a key frame at once. The list of kept sessions and the take by handle (a reload, another device of the same person) use the same path.

The limits:

- How long: `remote.keep_seconds` (default 300, at most 3600; 0 or empty turns keeping off, then the session ends with the WebSocket). Sessions that wait keep the time they began with.
- Ends for real: the person ends it (message 17), the remote machine ends it, a new connection in the same slot replaces it, the app session (cookie) that last held it signs out, or the time runs out. A signed-out app session is checked every 10 s while waiting.
- One browser at a time per session. A newer resume or take wins: the one attached (or still waiting for its turn) is told "taken" and closes. A token that was replaced answers "taken" to its owner and never takes the session back; taking it back goes through the handle with a question.
- Everything is per person: a token or handle of another person, an unknown or an ended one all get the same answer. The handle is public (it appears in the list); the token is not.
- The per-person limit is `remote.max_sessions` (default 8); the whole server is capped by the relay's slot count (16).

Decision: the session is kept on the server and not rebuilt, because a new login at the target would end the session that is already there (xrdp gives it to the new connection), and a phone on a changing network drops its line many times a day.
