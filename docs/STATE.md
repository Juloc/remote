# State

As of 27 Dec 2026.

## What runs

- v0.4.0-dev.11, since 26 Dec 2026. Last release: 0.3.0.
- Desktop and terminal sessions, file list and copy between servers, vault for logins, on its own or in JulOS, phone view of its own.

## Open

- Passwords in a simple view, sync with Bitwarden.
- The monitors page (a clickable draft lies with the owner), the agent (Windows help first).
- On its own: tiles or list, tabs at the top or left, a colour and short label per server, terminals told to the JulOS desk.
- "Own login" once JulOS has a door for the host login.
- A release needs the owner's yes.

## Known faults and gaps

- A rare hang in `RdpConnectTests` on GitHub.
- A file copied on one machine cannot be pasted into another window; owner, mode and dates are not kept.
- Not looked at: a real phone, Mac, Windows, Vaultwarden, two devices, Firefox.
- Small, later: phone terminal stayed black in a dev browser; closed terminal tabs leave tmux sessions on the target.
