# Plan: open machines side by side, without a page load

The owner's choices (22 Dec 2026, draft "Remote in JulOS und allein", accepted): the start page switches between list and tiles; open machines are tabs, at the top or at the left (settable); on a phone the name in the bar switches, a strip is too much height there; every machine has its own colour, a short label and a sign for terminal or desktop. In JulOS each machine is a window of the desk, so the tabs are only for Remote on its own. Gaps 21 and part of 17 of `GAPS-0.37.md`.

## How

One page keeps the machines alive: **`/sessions`** (workspace page, needs script; without script it is a link to `/connections`). Each open machine is a frame of our own origin that shows the session page that exists today (`/session/{id}` or `/session/{id}/terminal`). Nothing of a session page is built twice, and switching only changes which frame is seen.

- **Start** is the first tab: a frame of `/connections`, loaded when it is first shown. A link to a session in it is not followed but told to the page around it, which opens or fronts the tab.
- From a top-level `/connections` outside the desk, opening a machine goes to `/sessions?open=<id>`. In a window of the JulOS desk everything stays as it is (the desk opens a window). Without script the link is the session page itself.
- The open tabs (ids and order, no names, no secrets) are in `sessionStorage`, so a reload brings them back; the sessions themselves come back without a question (`kept-take.js`). At most 8 frames; the server's limit of sessions per person still counts and its answer shows in the tab.
- A hidden frame gets `visibility: hidden`, never `display: none` (its size must stay, else the machine changes its resolution). The page tells each frame whether it is in front (`rs.tab` message, same origin only, source checked): one in the back pauses its picture (`client.setPaused`), is silent (`audio.setActive(false)`) and lets go of held keys; a terminal goes on.
- A session page inside `/sessions` (its parent is our own page: `parent !== self` and same origin and not the desk) leaves out "back" and shows the tabs of the parent in its session list (the pill), with a tap that switches; "End session" closes its tab.
- Tabs show the colour and label of the machine, its name, the state of the line (a word for a reader, no dot as decoration) and a close button; middle click closes; the order changes by dragging; `Ctrl+Alt+PageUp/PageDown` switches also from inside a session (the frames tell the page). Closing a tab ends the session; closing the window keeps the sessions for the keep time.
- The place of the tabs (top, left) is a setting of the person on this device beside the tabs ("Tabs left / top") and in the settings page.

## Headers

Only `/connections` and `/session/*` may be framed, only by our own origin: the app sets the base's `SecurityHeaders.OwnPlaceKey` for a request whose `Sec-Fetch-Dest` is `iframe` and `Sec-Fetch-Site` is `same-origin`; `/sessions` alone gets `FrameSrcKey` with an empty list and `FrameSelfKey`. Tests: a framed session page from our own origin, one from another site (denied), every other page (denied).

## Colour and label

`Colour` and `Label` of a connection: from the connection when the person chose them, else made from its id (one of the base's category colours) and its name (up to two letters or digits). One part `ServerMark` (server and script give the same result) used by the list, the tiles, the tabs and later the desk's shortcuts.

## Steps

1. `ServerMark`, colour and label in the form (optional), list and tiles with the switch (kept per device).
2. `/sessions` with its frames, tabs, headers and tests.
3. The session pages know that they are a tab (front, back, list, end).
4. Look at it with two desktops and a terminal; a phone; reload; a line that breaks in a tab in the back.
