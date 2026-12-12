# Changelog

Versions follow SemVer. The version stands in `Directory.Build.props`.

## Unreleased

- Changed: the terminal session has the same frame as the desktop session: the same top band (connection menu with Reconnect, Full screen, font size, Search, Open address (the last https address on screen, for the sign-in of Claude Code and Codex), password from the vault and Disconnect; the clipboard button; the dot and the latency), the same bottom band (on a phone the same key row and ⋮ sheet, with Esc, Ctrl, Tab, the arrows and More keys; on a computer the window taskbar when the machine has an agent) and the same message line. The old terminal toolbar and its own key bar are gone; a notice about a copy or a font size now shows in the message line instead of over the terminal.
- Changed: a new connection is one form. The kind (Desktop RDP, Desktop VNC, Terminal SSH) is its first field, RDP is preselected and `?kind=` chooses another; the fields below change in place, and without script every group shows with its kind named. The page that only held the choice is gone. The server rejects a field of another kind.
- Changed: the connection form keeps only what is needed before connecting. Sound, speed over looks and resolution are set in the session's menu and kept in the connection (every device sees them); the frame rate is set there too and kept on this device. A setting that needs a reconnect says so and offers it. Stored values stay valid.
- Changed: base 2.0.0-dev.70 (the phone's frame: four places and More, Sign out in the menu).
- Changed: the picture session has a top band, the picture and a bottom band, and nothing lasting lies over the picture. It shows the connection (dot, frames per second, reaction time, data rate) and, with an agent, the machine's CPU, memory and disk load; a taskbar below the picture on a computer, icon chips and one row of keys on a phone, and one clipboard sheet (text both ways, photo, file).
- Added: the image is published as `ghcr.io/juloc/remote` on every version tag (dev tags too), and `store/install.json` lets the docker app's store install the app.

## 0.1.0

- Made from base 2.0.0-dev.27 with `new-app.sh`.
