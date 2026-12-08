# State (hand-over)

Last update: slice C (pages and sessions in the browser). Branch `claude/project-thread-7sqg6w`, nothing pushed.

## What exists

- **Engine (slice A):** RDP/VNC display and SSH terminal in `src/Remote/Integrations/Display`, `Ssh` (moved 1:1 from JulOS); its tests in `tests/Remote.Tests/Engine`.
- **JulOS client (slice B):** `Integrations/JulOs/`: `IJulOsDoors` / `JulOsClient` (vault list, get, put, delete with versions and a typed 409; hosts list; agent request, unused so far), `IJulOsLink` / `JulOsLink` (finds the connect key and the person's `sub`). 10 s limit, bounded answers, no redirects, no key or value in errors.
- **Connections (slice B):** `Data/Connections/` (`Connection` without secrets, `StoredConnection` with them, `ConnectionInput` that checks itself, `ConnectionJson` = vault entry `conn.<uuid>`, `v: 1`), `Logic/Connections/ConnectionBook` (list merged with the machines, read, save with version, delete, remember host key or certificate), `Service/Connections/` (`ListConnections`, `ReadConnection`, `SaveConnection`, `DeleteConnection`, `ConfirmHostKey`, `RememberCertificate`; all `Op.Execute`, permission `remote.use`, none a tool).
- **Pages (slice C):** `/connections` (grouped by machine, agent state, search), `/connections/new`, `/connections/{id}`, `/connections/{id}/delete`; `/session/{id}` (picture, workspace Remote) and `/session/{id}/terminal` (workspace Terminal), each leading to the other when the kind differs; `/settings/remote` (the `SettingRule`s: keep seconds, max sessions, RDPGFX, drive folder); `/` leads to `/connections`. Without JulOS the pages say so and link to `/settings/connect`. No migrations, no tables.
- **Session doors:** `POST /api/remote/ticket` (`OpenSession`), `GET/POST /api/remote/kept…` (list, take, end), the WebSockets `/api/remote/screen` and `/api/remote/ssh` and the download `/api/remote/clip/{ticket}`; the three raw ones are in `RawDoors` (`SessionDoors`): session cookie, same origin, permission `remote.use`, and the one-time ticket made for exactly this person and this session of the app (`Tickets<T>`, 30 s). The login goes into the ticket in server memory only; the answer holds kind, size, layout. Host key and certificate trust: `TrustWriter` through `ConfirmHostKey` / `RememberCertificate`.
- **Browser part:** `Pages/Sessions/*.js` (stream, terminal, codecs, audio, link health, status bar, vendored xterm 6) moved from JulOS; `SessionPage.js`, `TerminalPage.js`, `session-core.js`, `i18n.js` are written new. Texts of scripts come from `#rs-texts` (`SessionTexts`: keys `rs.js.*`, `rs.o.*`, `err.*`).
- Tests: `Connections/` (47, no network), `Sessions/` (ticket one-time, bound to person and session, expiry; planner holds the secret only in the ticket; pages without script and with JulOS in memory; doors refuse without session or ticket; the ticket answer holds no secret), page budgets.

## How the person gets to JulOS

The person signs in through JulOS (`users.hub_sub` is the `sub`), then connects JulOS at `/settings/connect` **as another app** with the rights `vault`, `hosts`, `agent` (the base keeps the key sealed; `AppConnections.GetAsync(origin)` opens it). Missing either: `julos.missing`. Right `vault` absent: `julos.scope`. Without `hosts` the list still works, with no machines.

## Not verified / open

- Never run against a real JulOS, a real RDP, VNC or SSH machine (none here; no `sshd`, no H.264 encoder on this machine, so the picture answers `session.no_picture`). Checked in a browser against JulOS in memory: the pages, the scripts load without errors, the login form, the unreachable-target messages, the doors (bad ticket refused, good ticket opens once, the same again refused). The picture, the terminal text, the clipboard, sound, resolution change and reconnect were not run.
- Base ask: the page policy is `style-src 'self'`; xterm's DOM renderer writes `<style>` elements and a style attribute, which the browser blocks (8 reports on the terminal page). With the WebGL renderer the text is drawn anyway; without WebGL it would not be. JulOS allowed inline styles. The base needs a way (a nonce, or a terminal part) before this is safe.
- Base ask: vendored scripts (xterm) live as page files named by file name only (`assets/p/<name>`); a base way for a vendored library would be cleaner.
- Not ported: touch gestures, custom key rows, file transfer UI, MCP/AI parts (docs/IDEAS.md).
- The SSH engine takes a password only; a private key and passphrase are stored and validated, not yet used.
- The connect page lists hub scopes `ai`, `signin`, `notify`; JulOS's rights `vault`, `hosts`, `agent` are asked as kind `app` today (see the base sync: `HubScopes`).
- `check.sh --quick`: file rules green; the tests step needs Docker (not here), so the whole test project was run by hand.
