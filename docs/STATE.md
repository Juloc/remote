# State (hand-over)

Last update: slice B (connections and machines, kept in JulOS). Branch `claude/project-thread-7sqg6w`, nothing pushed.

## What exists

- **Engine (slice A):** RDP/VNC display and SSH terminal in `src/Remote/Integrations/Display`, `Ssh` (moved 1:1 from JulOS); its tests in `tests/Remote.Tests/Engine`.
- **JulOS client (slice B):** `Integrations/JulOs/`: `IJulOsDoors` / `JulOsClient` (vault list, get, put, delete with versions and a typed 409; hosts list; agent request, unused so far), `IJulOsLink` / `JulOsLink` (finds the connect key and the person's `sub`). 10 s limit, bounded answers, no redirects, no key or value in errors.
- **Connections (slice B):** `Data/Connections/` (`Connection` without secrets, `StoredConnection` with them, `ConnectionInput` that checks itself, `ConnectionJson` = vault entry `conn.<uuid>`, `v: 1`), `Logic/Connections/ConnectionBook` (list merged with the machines, read, save with version, delete, remember host key or certificate), `Service/Connections/` (`ListConnections`, `ReadConnection`, `SaveConnection`, `DeleteConnection`, `ConfirmHostKey`, `RememberCertificate`; all `Op.Execute`, permission `remote.use`, none a tool).
- The scaffold's example feature (Items) is gone. The only page is `/settings` (appearance). No migrations, no tables.
- Tests: `tests/Remote.Tests/Connections/` (47, no network, no database).

## How the person gets to JulOS

The person signs in through JulOS (`users.hub_sub` is the `sub`), then connects JulOS at `/settings/connect` **as another app** with the rights `vault`, `hosts`, `agent` (the base keeps the key sealed; `AppConnections.GetAsync(origin)` opens it). Missing either: `julos.missing`. Right `vault` absent: `julos.scope`. Without `hosts` the list still works, with no machines.

## Next: slice C (pages and the browser part)

Pages for the list (machines and connections, agent online), the form (kinds, secrets as "stored" flags, ask each time), delete; then the session: ticket, relay, `Tickets`, host key and certificate trust through `ConfirmHostKey` / `RememberCertificate`, the browser script. Pages that call `ListConnections` need a `[Budget]` with the reason (an execute service opens its own connection, PERF-02). Add walkthrough rows and pages when there are pages.

## Not verified / open

- Nothing was run against a real JulOS; the client follows `JulOS/next/docs/VAULT.md`, `HOSTS-DOOR.md`, `AGENT-DOOR.md` only.
- Base question: the connect page lists hub scopes `ai`, `signin`, `notify` only; JulOS's rights `vault`, `hosts`, `agent` must be asked as kind `app`, but one origin holds one connection row, so connecting the same JulOS as hub and as app may overwrite one with the other. To clear with the base chief.
- The SSH engine takes a password only (`SshConnectOptions`); the private key and passphrase are stored and validated, the engine does not use them yet.
- The services are not tested through the framework (no database test with the fake); `ConnectionBook` and the client are.
- `check.sh --quick`: file rules name 4 uses of the system clock in the moved engine (CODE-05) and `SshLaunchTests.The_probe_command_...` fails on this machine (needs a real `sh` with a program): both come from slice A. Walkthrough not run.
