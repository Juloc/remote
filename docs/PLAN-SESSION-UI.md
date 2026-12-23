# Plan: the session like the old JulOS, without its faults

The owner compared the session with the old JulOS 0.37 on 11 Dec: he likes its phone and desktop session and wants them back, but better in four points: the ⋮ menu was too long and unsorted; the unfolded ^ rows were odd and half of the functions did not work; the clipboard needs a fixed place in a bar; **nothing may lie over the picture** (phone and computer); and the connection and machine-load information comes back on phone and computer, with the **numbers inside the load bars**.

Old sources (`julos/src/JulOS.Frontend/wwwroot`): phone `index.html` 126-185, `app.js` 273-322, 449-452, 511-528, 1451-1461, 1519-1628, 1863-1884, `style.css` 20, 69, 77, 122, 155-212, 370-380; desktop menus `desktop-remote.js` 15-164; status `bar-status.js` 14-81, `perf.js` 17-65, `desktop.css` 796-808.

## Version 2 after the first mockup (owner, 11 Dec): simple and intuitive

The owner found the first mockup still overloaded: too many menus, too much that nobody uses. He wants: on the computer a real **taskbar** at the bottom (and inside JulOS later integrated into the JulOS taskbar, see the dock note), on the phone **only icons** in the top row, and everything simple. This section wins over the sections below where they differ.

- **Computer top row:** left the dot and the connection name (menu: Neu verbinden, Vollbild, Passwort aus dem Tresor, Trennen). Right of it only icon buttons with a tooltip: Tastatur (one small panel: Strg+Alt+Entf, Win, Esc, Tab, Alt+Tab, Strg+C, Strg+V, F1-F12 in one row), Zoom − / "100 %" / Zoom + (a click on the number = fit), Ton (on/off toggle), Zwischenablage. No menus Kombis, Ansicht, Fenster; resolution and frame rate are automatic (frame rate and a fixed resolution stay on the connection's settings page). Right end: the info.
- **Computer bottom: a taskbar** like Windows 11 or the JulOS desk: centred program icons (32 px icon in a 48 px bar), a small line under a running program, a longer line under the active one, a number badge for several windows, hover shows the window titles, click as the old one (start, front, minimise, list), "+" opens the program list. Names only in the hover. Without an agent no bar.
- **Phone top:** the info line, and under it the window chips as **icons only** (40 px round, active outlined, count badge, mode chip as icon); long-press shows the names and the windows.
- **Phone bottom row:** Esc, Strg, Tab, Zoom −, Zoom +, Zwischenablage, ⋮, ^, Tastatur (unchanged).
- **Phone ⋮:** five lines, no groups: Neu verbinden, Vollbild, Ton an/aus, Passwort aus dem Tresor, Trennen.
- **Phone ^:** no tabs: one grid of the useful keys (Alt, Shift, Win, ← ↑ ↓ →, Enter, ⌫, Entf, Pos1, Ende, Strg+C, Strg+V, Strg+Z, Alt+Tab) and "Tasten bearbeiten" at the end. Photo, file and paste text live in the clipboard sheet only.
- **Clipboard sheet:** unchanged (machine's text with Copy; field with Send / Type; Photo; File).
- Touch mode stays on the connection's settings page, not in the session.

## The rule for everything

The page is three bands: **top band, picture, bottom band**. The picture (`.rs-stage`) is never covered by a lasting element. Toasts, the zoom "NN %", transfer progress, "reconnecting" and the speed numbers go into the bands, not onto the picture. Only a sheet or menu the person opened may lie over it while open, and the connect/disconnect box (when there is no picture). Colours only from the base's variables (`base/src/Base.Ui/Kit/tokens.css`: `--ok*`, `--warn*` where present, `--danger*`; COLOR-01), light and dark.

## Info (phone and computer)

- **Connection:** a dot (ok / warn: reaction over 300 ms or reconnected in the last 5 minutes / bad: not connected or reconnecting) and `60 fps · 35 ms · 2.1 MB/s` from the client's stats, every second.
- **Machine load (replaced by docs/DECISIONS.md 54; before: needs the agent):** three bars CPU, RAM, Disk, each 58 x 16 px, radius 4, the label and number INSIDE the bar (`CPU 23 %`, 10-11 px, tabular figures, readable on the fill and the track); fill ok below 75, warn from 75, danger from 90; dimmed when older than 10 s. CPU = load[0] / cpuCount (max 100), RAM = (total - available) / total, Disk = "/" or the fullest.
- **Server:** a new op `sysinfo` in `AgentPaths` (GET `/v1/host/sysinfo`); `AgentDoor` reduces the answer to `{cpu, ram, disk}` percentages on the server, so addresses, network and names never reach the browser. Poll every 3 s while the page is visible and connected, pause 30 s after an error, nothing without an agent.
- Without an agent only the connection part shows.

## Computer (fine pointer, 1000 px or wider)

- **Top band, one row 34 px** (decision 22, as in JulOS 0.37), in this order: the connection menu (dot, name, arrow: Reconnect, Full screen, Open address (terminal), Password from the vault (only with a vault), Back to the connections, Disconnect), then **Keys**, **Combos**, **View**, **Windows** (a picture with an agent), **Sound** (RDP), the clipboard button, the message line in the middle, the info on the right. A menu closes on a pick, a tap outside and Escape; a hold key keeps the Keys menu open so a second quick tap locks it. What a kind has is `session-parts.js` (`bandMenus`, `connectionMenuKeys`, `keysMenuKeys`), the items are `pc-menus.js`, the drawing `pc-bars.js`.
- **Menus:** Keys: Esc, Tab, Shift+Tab, Win, Ctrl+Alt+Del, hold Ctrl/Alt/Shift/Win (off, once, locked; the Keys button is marked while one is held), arrows, Enter, Backspace, Del, Home, End, PgUp, PgDn, F1-F12 (a terminal has no Win and no Ctrl+Alt+Del). Combos: the saved combinations, New, Edit, Reset; they are keys of the one key store of the phone editor (`rs.keyrows.v2`, `combos.js`), each with a scope (desktop: Ctrl+C/V/X/A/Z/F, Alt+Tab; terminal: Ctrl+C/D/Z/L/R, Ctrl+Shift+T), so both devices see the same ones. View (picture): zoom - and +, the percent, 75/100/125/150/200 %, Fit to window (all greyed with a fixed resolution), Resolution (like the window and four sizes), Frame rate (auto/60/30/eco/fast, per device), Speed over looks, Performance line (fps, response, rate, size, encoder, quality; kept per device). View (terminal): font smaller, larger, reset, Search. Windows: Desktop/App mode, Start a program, the open windows. Sound: on/off, volume 100/75/50/25/0 % (the gain of the audio output, kept per device), microphone on/off where the browser can record.
- **Bottom band (only with an agent):** the machine's windows as a taskbar row, 40 px chips (icon and name, active outlined, minimised dimmed), "+" to start a program, long-press or right-click for the window list. The machine's own panel is cut out by its work area (as now).
- Hidden in the session: the base's workspace tabs (Terminal, Files, Notes, +) and the separate vault button (now in the connection menu).

## Phone (coarse pointer)

- **Top band:** an info line of 20 px (dot, `35 ms · 60 fps`, the three bars) and below it, only with an agent, the window chips (52 px row, 40 px chips, mode chip, app groups with icon, name cut at 40, count, pin; "+"; scrolls sideways without a scrollbar; long-press 480 ms opens the window list: tap activates, × closes, New window). The machine's panel is not cut on the phone.
- **Bottom band, one row of 44 px keys** (round, `flex: 1 0 auto`, min-width 34 px, scrolls sideways, never wraps): Esc, Strg (one tap once, double tap locked), Tab, zoom out, zoom in, Clipboard, ⋮, ^, keyboard. Zoom: k x 1.12 / k / 1.12, k between 0.35 and 1.8, kept per connection, "NN %" in the message line. k starts at 0.8 on a phone.
- **⋮ sheet** (decision 22; opens above the bottom band, max 64dvh, closes on a pick, a tap outside, Escape), plain rows without section labels: Reconnect, Full screen, Sound (switch), Volume (value row with a list), Speed over looks (switch), Resolution, Frame rate, Touch mode (tablet/mouse/pad), Touch settings (the dialog of `touch-settings.js`), Keyboard (the picture moves when the keyboard opens, or the resolution follows, `kbpan.js`), Password from the vault (only with a vault), Disconnect. VNC has no sound, volume or speed. The terminal's sheet: Reconnect, Full screen, Font -, +, reset, Search, Open address, Password, Disconnect. The rows come from `phoneSheetKeys`.
- **^ unfold:** one segmented row (Keys | Combos | Functions, 32 px) and under it the keys of the chosen tab in a wrapping grid of 36 px keys. Keys: Alt, Shift, Win, arrows, Enter, Backspace, Del, Home, End, PgUp, PgDn. Combos: Strg+C/V/X/A/Z, Strg+F, Alt+Tab. Functions: only these four, each verified to work: Paste text (types the device's text into the machine), Send photo, Send file, Password. The open state and the tab are kept in localStorage (`rs.rows.expanded`, `rs.rows.group`); a first visit starts folded.
- **Vault:** no lasting pill in the dock; it opens from ⋮, Functions and (computer) the connection menu. The pills of a detected password prompt in the terminal stay.

## Clipboard (both)

A Clipboard key (phone: bottom band; computer: top-row menu) opens a sheet: the machine's last copied text with "Copy to this device"; a text field with "Send to the machine" (puts it into the machine's clipboard) and "Type it" (types it); Send photo; Send file. It replaces the clipboard chip on the picture. Everything in it is checked against the xrdp probe.

## Steps (one commit each)

1. Server: op `sysinfo` with the reduced answer, its tests.
2. Bands: three-band layout, the message line, nothing lasting over the stage (toasts, zoom %, transfer, reconnect pill, perf overlay moved).
3. Info: dot, connection text, the three bars with numbers inside, polling rules.
4. Computer: top row with the menus as listed, connection menu, clipboard entry; bottom taskbar row; workspace tabs and vault button hidden in the session.
5. Phone top band: info line and chips with long-press.
6. Phone bottom band: the new fixed row (`key-rows.js` `DEFAULT_ROWS` id `bar`; a saved layout without the new actions gets them once, keeping the person's own keys), sticky Strg, zoom.
7. Phone ^ with the segmented tabs and the four working functions; ⋮ sheet with the four groups; the top "Menu" button and the dock vault pill removed.
8. Clipboard sheet (both).
9. Docs: `docs/STATE.md`, `docs/DECISIONS.md` (one line: session like the old JulOS, nothing over the picture, the owner's wish of 11 Dec), texts in `de.txt` and `en.txt`.

## Tests (security and pure logic)

- xUnit: `sysinfo` op builds only GET `/v1/host/sysinfo`; the answer is reduced to three numbers (an agent answer with addresses and names gives none of them); no agent → available false.
- node: load percentages from a sysinfo body (load/cpuCount capped, memory, fullest disk), level thresholds, connection level; zoom step and clamp; saved key layout migration; expanded/tab state; chip order and the 40-character cut.

## Done means

- node tests and the `Sessions` xUnit tests green; `check.sh` with the walkthrough green.
- Looked at against the local xrdp probe (`127.0.0.1:3390`, the test image's throwaway user) through the dev host (`REMOTE_DEV_RDP`, fake agent answering windows and sysinfo): pictures at 375 x 812 and 1440 x 900, light and dark: plain session, ^ open on each tab, ⋮ open, clipboard sheet open, a long-press list; each Function and each clipboard action tried once against the probe. No console errors. Nothing lasting over the picture in any picture. The report names the files.
- Not in this plan: the remote windows in the JulOS desk dock (a later step with the base), temperature, the control centre, "Remember zoom for this app", the colour editor of the keys.
