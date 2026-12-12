# Remote in the JulOS desk: one window per session (plan, 12 Dec 2026)

Agreed between the Remote chief and the JulOS chief. It follows the family pattern sheet, which the owner approved: "Remote's sessions become windows of Remote in the taskbar's window list, not pills".

- Every session is its own desk window. The desk taskbar groups these windows under the Remote icon, so the window list is the session list. Remote sends no `baseDock.set` for its sessions.
- A new session: Remote asks the desk for a new window with the address `/s/<id>`. This uses base's desk part "an app asks the desk for a new window with an address", which comes with base's desk round. Closing the window ends the session. A click in the list focuses it.
- The remote machine's own windows (from the agent): the Remote chief proposes keeping them inside the session, not in the desk taskbar. The JulOS chief puts this to the owner as a question. Until he answers, Remote keeps its window list in one module (`pc-bars.js` / `phone-bars.js`), so that it can later appear as entries under the session window.
- Nothing is built before base tags the desk round.
