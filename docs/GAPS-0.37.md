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
