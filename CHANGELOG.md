# Changelog

Versions follow SemVer. The version stands in `Directory.Build.props`.

## Unreleased

- Fixed: when a desktop server answers with a plain secure connection although a sign-in before the session was offered, the password is no longer handed over on a first connection to that server; the server shows its own sign-in instead.
- Fixed: a desktop connection that gets no answer at all now ends after a minute instead of waiting without end.
- Fixed: a desktop server can no longer start the session before it has told its capabilities; the connection fails with a clear message.
- Fixed: a user name written as `DOMAIN\` without a user is refused in the form, and a session with such a name asks for the sign-in instead of failing with a confusing message.
- Fixed: a read-only shared folder can no longer be made to create files or folders by an unusual request from the server.
- Fixed: a desktop server can no longer fill the memory with oversized requests for the shared folder.
- Fixed: a graphics message that claims a large size but carries almost nothing no longer takes memory.

## 0.2.2 (2026-12-13)

- Changed: base 2.0.0 (the released version; small fixes to charts, card titles and the dot in a table row's line).
- Fixed: when a terminal closes, a reply that is still being sent (for example the answer to a file upload) is finished first, so the connection ends cleanly instead of being torn down.

## 0.2.1 (2026-12-13)

- Changed: the README is a product page with pictures (made by `dev/screenshots.sh`, which takes them with the dev host because the connections live in the vault).

## 0.2.0 (2026-12-13)

- Changed: base 2.0.0-dev.72. Deleting a connection opens a small dialog over the list or the edit page that names the connection (without script it is the page); it stays final, there is no bin. The settings are one page in the app's own menu, the sessions' installation settings sit under Administration. "New connection" stands in the head on a computer.
- Added: inside the JulOS desk, "Open" of a connection opens the session in a window of its own (the taskbar lists the sessions); the window is named like the connection, a terminal adds its shell title, and its name menu has no "Back to the connections". Closing the window ends the session as before.
- Changed: the desktop session's top band is back to what the old remote of JulOS 0.37 had, in one row of 34 px: the connection menu (Reconnect, Full screen, Password from the vault, Back to the connections, Disconnect), Keys (Esc, Tab, Shift+Tab, Win, Ctrl+Alt+Del, hold keys Ctrl/Alt/Shift/Win that show off, once or locked, arrows, Enter, Backspace, Del, Home, End, PgUp, PgDn, F1-F12), Combos (your saved combinations, New, Edit, Reset; the same keys as the phone's key editor), View (zoom with 75 to 200 %, Fit to window, Resolution, Frame rate, Speed over looks, a performance line), Windows (with an agent), Sound (on or off, volume 100 to 0 %, microphone), the clipboard and the info. The terminal has the same band with its own keys, its combinations (Ctrl+C, D, Z, L, R, Ctrl+Shift+T) and View with the font size and Search.
- Changed: the phone's menu sheet lists Reconnect, Full screen, Sound, Volume, Speed over looks, Resolution, Frame rate, Touch mode, Touch settings, Keyboard (the picture moves or the resolution follows when the keyboard opens), Password from the vault and Disconnect, without section labels; the terminal's sheet has the font, Search and Open address.
- Added: sound, resolution and speed over looks are fields of the connection form again (new and change). They are the same stored values the session menu changes, so a change in the session shows in the form next time.
- Changed: the terminal session has the same frame as the desktop session: the same top band (connection menu with Reconnect, Full screen, font size, Search, Open address (the last https address on screen, for the sign-in of Claude Code and Codex), password from the vault and Disconnect; the clipboard button; the dot and the latency), the same bottom band (on a phone the same key row and ⋮ sheet, with Esc, Ctrl, Tab, the arrows and More keys; on a computer the window taskbar when the machine has an agent) and the same message line. The old terminal toolbar and its own key bar are gone; a notice about a copy or a font size now shows in the message line instead of over the terminal.
- Changed: a new connection is one form. The kind (Desktop RDP, Desktop VNC, Terminal SSH) is its first field, RDP is preselected and `?kind=` chooses another; the fields below change in place, and without script every group shows with its kind named. The page that only held the choice is gone. The server rejects a field of another kind.
- Changed: the connection form keeps only what is needed before connecting (see the next version of this line above: sound, speed and resolution are fields again). Sound, speed over looks and resolution are set in the session's menu and kept in the connection (every device sees them); the frame rate is set there too and kept on this device. A setting that needs a reconnect says so and offers it. Stored values stay valid.
- Changed: base 2.0.0-dev.70 (the phone's frame: four places and More, Sign out in the menu).
- Changed: the picture session has a top band, the picture and a bottom band, and nothing lasting lies over the picture. It shows the connection (dot, frames per second, reaction time, data rate) and, with an agent, the machine's CPU, memory and disk load; a taskbar below the picture on a computer, icon chips and one row of keys on a phone, and one clipboard sheet (text both ways, photo, file).
- Added: the image is published as `ghcr.io/juloc/remote` on every version tag (dev tags too), and `store/install.json` lets the docker app's store install the app.

## 0.1.0

- Made from base 2.0.0-dev.27 with `new-app.sh`.
