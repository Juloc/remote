# Parity with JulOS 0.37

**Superseded on 23 Dec 2026 by `GAPS-0.37.md`**, which compares how it feels to use; this list counts features.

The owner's order of 13 Dec 2026 (through the coordinator): Remote gets every setting and function the remote part of JulOS 0.37 had, better file copy and paste, and what helps from an outside project. This list was read from JulOS tag `v0.37.0` and today's Remote (13 Dec). State: **same**, **partly**, **missing**, **left out (decision)**, **not Remote's** (it belongs to JulOS or base), and **built** once a wave delivers it. `w/` is `src/JulOS.Frontend/wwwroot` of JulOS 0.37.

Waves (one builder each, disjoint files): **W1** small finds and the trust step (decision 29), **W2** connection list and form, **W3** files and clipboard, **W4** session extras (PC and phone), **W5** terminal (tabs, panes, reattach, SFTP files).

| Area | Item | 0.37 where | Remote state | Wave |
|---|---|---|---|---|
| Connection form | Name, kind, user, machine from the JulOS host list, address and port | w/index.html `connDlg` | same | |
| Connection form | Use the JulOS host's login ("own login") | w/index.html `connOwn` | missing | W2 |
| Connection form | Password stored, empty = ask, forget | w/index.html `connPw` | same | |
| Connection form | Domain, keyboard layout, fixed resolution, speed over looks | Logic/ConnectionRules.cs | same | |
| Connection form | Drive folder, writable | w/index.html `connDrive` | same (own subfolder, decision 25) | |
| Connection form | SSH program, work folder, keep alive, notes | w/index.html | same | |
| Connection form | Connection in a folder | w/folders.js | built (W2): optional folder field with the existing folders to pick; the list groups by folder when any has one | W2 |
| Connection form | Own icon | w/icon-picker.js | built (W2): one of 16 sprite icons, shown before the name; default is the kind's icon | W2 |
| Connection form | Order by hand (up, down) | w/index.html `connUp` | built (W2): optional place in the form; "Move up" / "Move down" in the row menu (script) swap within the group | W2 |
| Connection form | "Claude" / "Codex" tile from a terminal connection | w/terminal-programs.js | built (W2): row menu entries and buttons on the page of a terminal connection open the new form filled in; the login is not copied | W2 |
| Connection form | Delete | w/index.html `connDelete` | same (decision 23) | |
| Connection form | Quick connect without saving | w/quick.js | built (W2): /connections/quick; the login is kept in server memory only (4 h without use), the session page has no edit link; needs the JulOS link like every session | W2 |
| Connection form | Trust a host key or certificate on first use, warn on change | ConnectionStore.cs | built: same, and RDP without NLA asks "Trust and sign in" (decision 29, error 801) | W1 |
| Session PC | Top band: connection, Keys, Combos, View, Windows, Sound | w/desktop-remote.js | same (decision 22) | |
| Session PC | Session in its own browser window, pin back | w/popout.js | built differently: `popout.js`, the window is the same session page and takes the kept session over (needs the keep time above 0); full test in a browser still to do | W4 |
| Session PC | Free action list in the connection menu | w/desktop-remote.js | built: `action-list.js`, the own keys of the one key store, per connection or per device | W4 |
| Session PC | Keys, sticky modifiers, combos, zoom 75-200 %, frame rate, performance line, full screen | w/desktop-remote.js | same | |
| Session PC | Keyboard lock in full screen (Esc, Alt, Win, Ctrl+W/T/N, F4, F5 go to the machine) | w/app.js `LOCKED_KEYS` | built: `kb-lock.js` (Chrome and Edge; a hint once elsewhere) | W4 |
| Session PC | Maximize, immersive, several sessions with a switcher | w/sessions.js | left out (decision 21) | |
| Session PC | Windows menu, taskbar under the picture, panel cut from the work area | w/desktop-taskbar.js | same (by hand: left out, decision 15) | |
| Session PC | Pinned programs | w/app.js | left out (decision 15) | |
| Session PC | Pointer, I-beam, status messages | w/app.js | same | |
| Session PC | Another session to the same target | w/index.html `extra` | built: `extra-session.js`, a new tab with `?extra=1`; the limit answers in the new tab | W4 |
| Session PC | PC and phone layout follow a width change without reload | — | built: both session pages rebuild their bands when the phone test (600 px or coarse pointer) changes; the connection stays | W1 |
| Session phone | Key bar and grid, key editor, touch modes and settings, pinch, keyboard pan or resize, window chips | w/app.js, w/touch-*.js | same | |
| Session phone | Key rows on the server across devices | w/prefs.js | left out (decision 6) | |
| Session phone | Keyboard opens on a text field, with a switch | w/index.html `autoKb` | built: `kb-mode.js`, switch in the phone menu | W4 |
| Session phone | Keyboard mode (images, suggestions, none) | w/app.js `applyKbMode` | built: with images, with suggestions, without (a password field); images from the keyboard go as files | W4 |
| Session phone | Display size steps, performance line, microphone with indicator in the phone menu | w/index.html | built: rows in the phone menu, "Microphone on" button in the info line | W4 |
| Session phone | Clipboard chip over the picture | w/clip-panel.js | left out (decision 16) | |
| Session phone | Install as an app, colours | w/pwa.js, theme | not Remote's (base: manifest, look) | |
| Terminal | xterm, scrollback, font size, search, host key dialog, OSC 52, paste confirm | w/terminal.js | same | |
| Terminal | Copy and paste as menu rows | w/desktop-remote.js | built | W5 |
| Terminal | Tabs | w/terminal-session.js | built | W5 |
| Terminal | Split panes | w/term-layout.js | built (PC only) | W5 |
| Terminal | Program quick keys | w/terminal-programs.js | left out (decision 20) | |
| Terminal | Reattach tmux by itself after a drop | w/terminal-session.js | built | W5 |
| Terminal | Share with an AI agent (MCP) | w/terminal-share.js | left out (IDEAS) | |
| Files | Text clipboard both ways, paste, send or type text | w/clip-sync.js | same (decision 26) | |
| Files | Send files (picker, drop, paste) | w/app.js | same | |
| Files | Send a folder (picker, also on a phone) | w/app.js `pickFolder` | built: a "send folder" key in the clip sheet (picker with kept relative paths, also on a phone); over-limit or bad paths are refused in words before anything is sent; progress and cancel | W3 |
| Files | Photos: auto-paste switch, "paste image" key | w/app.js | built: switch in the clip sheet (per device, `rs.autopaste`) and a "paste image" key; one picture sent with the switch on is pasted on the machine | W3 |
| Files | An image copied on the machine: view, copy, save | w/app.js `renderRemoteItem` | built: the clip sheet shows it with save and copy; an offer the device refused (no gesture) waits and is offered again at the next tap or key, lost after one minute, and after a reconnect (resume keeps it, a new session drops the list) | W3 |
| Files | Files copied on the machine: download, a folder as ZIP, progress | w/app.js `downloadRemote` | built: file rows in the clip sheet with download, save as ZIP, progress and cancel | W3 |
| Files | Clipboard diagnostics | w/clipdiag.js | built: `clipdiag.js`, `diag-sheet.js`; shorter than 0.37 | W4 |
| Files | Terminal upload with second-factor approval | w/term-upload.js | dropped (docs/DECISIONS.md 40, the owner, 15 Dec): no confirmation step, the button is the confirmation; the administrator's switch and the question before overwriting stay | W3 |
| Files | Audit log of transfers | FileAuditStore.cs | built: every transfer writes one line (`remote.upload` / `remote.download`: connection, files, bytes, way, result; never a name or content) into the base's `AuditStore`, no table of its own; shown in the security history | W3 |
| Files | Browse and download files of an SSH connection | Files/RemoteFileEndpoints.cs | built | W5 |
| Sound | On/off, volume | w/desktop-remote.js | same | |
| Sound | Microphone in the phone menu, "on" indicator | w/index.html `micLive` | built (phone menu row and indicator) | W4 |
| Sound | Sound and microphone diagnostics | w/audiodiag.js | built: `audioLines` in `audiodiag.js`, `diag-sheet.js` | W4 |
| Settings | Keep time, sessions per person, RDPGFX, drive folder, GPU encoder, clipboard limits | Program.cs | same | |
| Settings | The encoder in use shown in the log at start | — | built: `EncoderReport.Summary` in the log at start, `diag encoders` prints the report | W1 |
| Agent | Health, windows, activate, minimize, close, apps, launch, mode | AgentEndpoints.cs | same (decision 15) | |
| Agent | Install command of the host agent in a new terminal; host actions | w/hostactions.js | not Remote's (JulOS hosts page) | |
| Other | Keep and resume a session with a token | w/resume.js | same | |
| Other | Take a kept session back after reload or from another device | w/kept.js | built: `kept-take.js`, the page asks "take back" or "start new" before it opens a session (one watched elsewhere needs the yes) | W4 |
| Other | Type a password from a password manager | w/app.js | same (vault) | |

Counts on 13 Dec: 48 same, 13 partly, 19 missing, 9 left out, plus a few that belong to JulOS or base.

The outside project (MIT): the only new piece for the engine is the server-side downscaler (a fixed-size VNC or RDP picture scaled down before encoding, for a phone); "sharpen when still" with browser acks is already in Remote. Taken in W3 or later with attribution in the file and here.
