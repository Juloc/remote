# State

As of 30 Dec 2026.

## Where it stands

- `dev` carries 0.4.0 dev versions; the last release is 0.3.0. Way back from 0.4.0: [ROLLBACK-0.4.0.md](ROLLBACK-0.4.0.md). A release needs the owner's yes.
- Built: desktop (RDP, VNC) and terminal sessions, kept across a broken line; files listed, uploaded, downloaded and copied between servers; the person's Vaultwarden in the browser; the start with a list or tiles; open machines as tabs; on its own or inside JulOS.
- Audit of 30 Dec: encryption that was remembered stays required (decision 59), one picture has a size limit (60), a folder ZIP is complete or says so (61), the script tests run on GitHub.

## Open

- Several monitors: the engine does them, the page does not (a clickable draft lies with the owner).
- An agent of our own, Windows help first; "own login" once JulOS has a door for the host login; a graph of the connection once base has one ([wishes](PLAN-WISHES-2026-12-22.md)).
- Sharing a terminal with an AI ([IDEAS.md](IDEAS.md)).
- The app's memory limit against large screens: to be decided.

## Known faults and gaps

- A rare hang in `RdpConnectTests` on GitHub.
- Copies between computers do not keep owner, mode and dates.
- Seen on 23 Dec, not looked at since: a file from the machine takes three presses; in a tab on a computer the picture is lower than in JulOS 0.37; in a JulOS window full screen, clipboard and microphone depend on the desk's frame.
- Small: a phone terminal stayed black in a dev browser; closed terminal tabs leave tmux sessions on the target.
- Tests that need OpenH264 or a real xrdp or VNC server are skipped on GitHub.
- Not looked at: a real phone, Mac, Windows, Vaultwarden, two devices, Firefox.
