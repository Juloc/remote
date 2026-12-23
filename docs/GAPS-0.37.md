# What Remote still does worse than JulOS 0.37

The owner, 23 Dec 2026: the old JulOS is switched off only when Remote is at least as good and usable as in the old one, on the PC and on the phone. Two reviewers compared the code of both by the steps of daily use (not by features, as `PARITY-0.37.md` does; that list was too kind on sound, microphone, paste and the kept session). Old paths: `src/JulOS.Frontend/wwwroot` of JulOS tag `v0.37.0`. State: **open**, **built** (in code, tested), **seen** (looked at beside the old one).

| # | Where | What the old one does and Remote does not | State |
|---|---|---|---|
| 1 | both | Sound is on after connecting, also after a broken line, unless switched off (`app.js` startAudio) | seen |
| 2 | both | The microphone may be used at all: base's header forbids it (`microphone=()`) | seen (23 Dec: a tone and a speech-like signal from the browser recorded on an xrdp desktop; base has the option now). In a JulOS window it needs JulOS: `allow="microphone"` on the frame and Remote's address in the `Permissions-Policy` of the page around it (`microphone=(self "https://remote.example.com")`; `(self)` alone is not enough) |
| 3 | PC | Ctrl+V only presses the key when the machine holds the newer copy; formatting, files and pictures copied there survive (`paste-rules.js` vmHolds) | seen |
| 4 | PC | Ctrl+V waits until the machine took the new clipboard, else the text before is pasted (PasteGate) | seen |
| 5 | PC | Cells of Excel and Word are pasted as text, files are sent and then pasted (classifyPaste) | built |
| 6 | PC | A held Ctrl goes on after a paste (Ctrl held, V, S saves) | seen |
| 7 | PC | Characters come from a text field: dead keys and AltGr work | seen |
| 8 | both | An own session comes back without a question after a reload or a switch (`kept.js` decide) | seen |
| 9 | phone | The page gets smaller when the keyboard opens (`interactive-widget=resizes-content`; the visible area on an iPhone) | built (stopgap); the JulOS frame needs the base |
| 10 | phone | A keyboard closed with the back gesture comes back with one tap; the key closes it too | seen |
| 11 | phone | A modifier is released after the next key or tap | seen |
| 12 | phone | With the keyboard open the picture can be moved by hand | built |
| 13 | phone | Backspace and corrections of the keyboard do not remove wrong letters | seen |
| 14 | both | Paste says why the clipboard of the device could not be read instead of pasting something old | built |
| 15 | both | Terminals try for ten minutes and at once when the page is visible again | built |
| 16 | phone | Swiping, corrections and dictation in the terminal (own text field, `terminal-session.js` externalKeyboard) | built |
| 17 | both | One click on a connection opens it (the name opens the form today); "Continue" and the last used ones come first | built |
| 18 | both | All programs of the machine can be started (the list is cut at 80); search | built |
| 19 | both | In the JulOS window: full screen, clipboard and microphone (`allow` of the frame) | open, base |
| 20 | phone | More height for the picture: 56 px of bars instead of 160 | seen: 676 of 780 px for the picture, 664 in the old one |
| 21 | both | Switching between machines without a page load; the one just left stays in the list | seen |
| 22 | PC | A tab number of a closed terminal is free again | built |
| 23 | PC | Full screen can be only the picture | seen |
| 24 | PC | Programs of the machine in the taskbar: close with the middle button, menu, pinned ones | built |
| 25 | both | A terminal can be shared with an AI | open, later |
| 26 | both | The layout of the browser's keys follows the connection (today always German) | built |
| 27 | PC | The fast engine: the server's own H.264 passed on | seen with xrdp 0.10.7 of the Debian backports (`RDPGFX.md`); the xrdp of Debian 13 itself has none |

## The second look, 23 Dec 2026 (0.4.0-dev.1 beside 0.37)

Somebody who did not build it went through a day's steps in a real Chromium window (PC, keys made at the X level, the PC's own clipboard) and with an emulated phone of 375 px, both versions against the same throwaway xrdp desktops and sshd. Nothing broken was found.

| Step | 0.37 | 0.4.0-dev.1 | Verdict |
|---|---|---|---|
| Clicks from the start page to the picture | 2 (phone 1) | 1 (phone 1); 2 more the first time for a machine typed by hand in the server's own network: allow, trust the certificate | better |
| Height of the picture in a tab, 814 px page | 806 px | 730 px: the row of tabs and the bar stay | **worse** |
| Letters, umlauts, AltGr, Shift, quick typing | all | all, also from a US keyboard to a German desktop (0.37 not tried there) | same |
| Ctrl+C, X, V, Z, S, F, P, R, F5, held Ctrl | all | all | same |
| Windows key | does not arrive in a tab | arrives in a tab; in full screen Esc, Alt and the Windows key | better |
| Text both ways, crosswise, newest wins | works | works | same |
| Picture, file to the machine | works | works | same |
| Folder to the machine | refused with an English message | arrives as a ZIP file | better |
| Picture from a Linux desktop | BMP only | BMP only without the helper of `tools/linux-desktop` | same |
| File from the machine | its message says "tap to load" (not followed to the end) | three presses: clipboard, the row's menu, the file | **worse** |
| Folder from a Linux desktop | nothing, and nothing is said | the same without the helper | same |
| Sound on after connecting | yes | yes | same |
| Full screen and back | works | works; top edge, long Esc | same |
| Pulling the window | scaled, sharp after it stands still | the same; moved without a new size: nothing is sent | same |
| Second machine | a second window | a tab, back in 0.2 s, typing goes on without a click | better |
| A file copied on one machine, pasted on the other | not looked at | the text copied before is pasted, nothing is said | open |
| Terminal: typing, Ctrl+C, paste, scroll, resize | works | works; Ctrl+C copies a selection | same |
| Reload | asks "Connect again" | back by itself in 1.6 s | better |
| Line cut for 10 s | typing again after 0.9 s | after 2.1 s, by itself | same |
| Closed and opened again | the same session | the same session | same |
| Phone: keyboard, Ctrl for one key, tap, double tap, right click by holding, two-finger scroll | works | works | same |
| Phone: two-finger zoom | off at first | on | better |

Seen once and not again: on a PC under very heavy load a pinch zoomed the whole page instead of the picture; later 10 of 10 were right. The cross of a tab is a part of the tab's button and cannot be reached by the keyboard (base `FrameTabs`).
