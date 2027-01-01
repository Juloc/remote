# Remote: rules of this repository

Opens the person's machines in the browser, a desktop or a terminal, from phone or computer, with their logins stored encrypted in the app. Built on the shared framework. base version: **2.0.1-dev.190**

`base/` is a copy and is never edited here; a fault or a missing part is mended in the base repository. How an app is built: [base/START.md](base/START.md). What runs and what is open: [docs/STATE.md](docs/STATE.md).

## Special here

- The logins of the person's machines are the most precious thing: sealed in the vault, never logged, shown only as `docs/DECISIONS.md` allows.
- The app connects to real machines: every address goes through its outbound guard; file sending to the host is off by default.
- What was remembered about a machine (host key, certificate) is never traded for something weaker without the person's yes.
- RDP, VNC and terminal are own engines; own MD4 and RC4 exist only for the NTLM part of RDP sign-in, tested against the official vectors.
- A running session is precious: closing a page or tab keeps it for the keep time, it does not end it.
- Works on its own and inside JulOS (windows, agent of a machine, hub); test both.
- Test against throwaway servers only (`dev/vnc/test.sh`, `tools/linux-desktop`, `REMOTE_DEV_ALONE=1`); third-party notices in `docs/THIRD-PARTY.md`.
- Nothing private in the repository, also not in tests and pictures.

## Where things are

| Path | What |
|---|---|
| `src/Remote/Integrations/Display` | picture engines (RDP, VNC) |
| `src/Remote/Integrations/Ssh` | terminal and SFTP |
| `src/Remote/Logic/Vault` | stored logins |
| `src/Remote/Logic/Sessions` | sessions, keeping, transfers |
| `src/Remote/Pages/Sessions` | the session pages and their scripts |
| `dev/vnc`, `tools/linux-desktop` | throwaway servers to test against |

Look up when needed: [DECISIONS](docs/DECISIONS.md) (by number), [KEYS](docs/KEYS.md), [SESSION-KEEP](docs/SESSION-KEEP.md), [DRIVES](docs/DRIVES.md), [RDPGFX](docs/RDPGFX.md), [DEVELOPMENT](docs/DEVELOPMENT.md), [LESSONS](docs/LESSONS.md), [way back from 0.4.0](docs/ROLLBACK-0.4.0.md), [wishes not built](docs/PLAN-WISHES-2026-12-22.md).

## Run and check

- Run: `docker compose -f docker-compose.yml -f docker-compose.build.yml up -d --build`; without Docker see [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).
- Test what you changed: `devq nice -n 10 dotnet test --project tests/Remote.Tests/Remote.Tests.csproj -- --filter-class "*<Name>*"` with `BASE_TEST_DB` set; the script tests as in [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md). All checks run on GitHub on every push to `dev`.
- Tests that code a picture need OpenH264 2.4.1 (`libopenh264.so.7`, also via `LD_LIBRARY_PATH`); without it they are skipped (GitHub installs it).
