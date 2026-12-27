# Remote: start here

Opens the person's machines in the browser, a desktop or a terminal, from phone or computer, with their logins stored encrypted in the app.

Built on the shared framework. base version: **2.0.1-dev.135** (the copy in `base/`, never edited here).

**Read first:** [base/START.md](base/START.md) (how an app is built; until this copy has it, [base/RULES-INDEX.md](base/RULES-INDEX.md)), then [docs/STATE.md](docs/STATE.md) (what runs, what is open).

## Special here

- The logins of the person's machines are the most precious thing: sealed in the vault, never logged, shown only as `docs/DECISIONS.md` allows.
- The app connects to real machines: every address goes through its outbound guard; file sending to the host is off by default.
- RDP, VNC and terminal are own engines; own MD4 and RC4 exist only for the NTLM part of RDP sign-in, tested against the official vectors.
- A running session is precious: closing a page or tab keeps it for the keep time, it does not end it.
- Works on its own and inside JulOS (windows, agent of a machine, hub); test both.
- Test against throwaway servers only (`dev/vnc/test.sh`, `tools/linux-desktop`, `REMOTE_DEV_ALONE=1`); third-party notices in `docs/THIRD-PARTY.md`.

## Where things are

| Path | What |
|---|---|
| `src/Remote/Integrations/Display` | picture engines (RDP, VNC) |
| `src/Remote/Integrations/Ssh` | terminal and SFTP |
| `src/Remote/Logic/Vault` | stored logins |
| `src/Remote/Logic/Sessions` | sessions, keeping, transfers |
| `src/Remote/Pages/Sessions` | the session pages and their scripts |
| `dev/vnc`, `tools/linux-desktop` | throwaway servers to test against |

## Look up when needed

- [docs/DECISIONS.md](docs/DECISIONS.md): why things are as they are
- [docs/KEYS.md](docs/KEYS.md), [docs/SESSION-KEEP.md](docs/SESSION-KEEP.md), [docs/DRIVES.md](docs/DRIVES.md), [docs/RDPGFX.md](docs/RDPGFX.md): keys, kept sessions, drives, graphics pipeline
- [docs/ROLLBACK-0.4.0.md](docs/ROLLBACK-0.4.0.md): way back from 0.4.0 to 0.3.0
- [docs/PLAN-WISHES-2026-12-22.md](docs/PLAN-WISHES-2026-12-22.md): the owner's wish list
