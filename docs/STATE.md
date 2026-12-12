# State (hand-over)

- night-r2 (12 Dec): base 2.0.0-dev.70; C3 one form for a new connection (kind is its first field, `ConnectionNewPage.js` changes the groups in place, the server rejects fields of another kind); C5 sound/speed/resolution leave the form: kept in the connection by `SaveSessionSettings` (`/api/remote/session-settings`), frame rate and zoom stay per device (`rs.q.<id>`, `rs.k.<id>`); rules in `session-settings.js`.
- ut-pages (12 Dec): connection pages fixed for user-test faults 1, 2, 7, 8, 9: the list name leads to `/connections/{id}`, "new for this machine" is a main row action; a failed save of a new connection keeps kind, machine and values (form posts to `?kind=`); kind choice is a stacked row list; the form is in cards (Connection, Sign-in, Screen and sound / Terminal, Notes); shorter switch texts on `/settings/remote`. Test: `ConnectionNewPageTests`.
Last update: security review of the vault (below), after vault step 5 (editing, decision 13), after vault step 4 (the phone interface, decision 12), after vault step 3 (the interface in the session pages and on /settings), after the server side of the vault settings and the base copy at 2.0.0-dev.49. Branch `claude/project-thread-g7noyk`, nothing pushed.

## Old feel (branch old-feel, plan docs/PLAN-OLD-FEEL.md)
Steps 1-8 one commit each. Done so far: step 1 (view wrapper, `fit.js`, mouse through the display box), step 2 (`sizegate.js`: SizeGate, k, remote size; panels and status over the stage), step 3 (pointer drawn, I-beam opens the phone keyboard), step 4a (full-window session, `menu.js`, slim menu row, phone dock), step 5 (zoom presets and pinch set k; quality per connection), Looked at in a headless Chromium against a throwaway xrdp target (fake agent, 11 Dec): the whole desktop fits, the pointer shows, the window bar replaces the machine panel. Not looked at: a real agent, a real machine, sound, touch gestures, the vault popover.

Steps: step 8 (GPU compose file, encoder env read), step 7 (window bar `winbar.js`, `remote-apps.js`, panel cut `taskbar-geom.js`), step 6 (agent door `POST /api/remote/agent`, `AgentDoor`, `AgentPaths`, tests in `AgentDoorTests`). Tests: `node --test tests/frontend/session`.

Env of the engine: `REMOTE_ENCODER` (auto, software, vaapi), `REMOTE_CODEC` (auto, h264, h265) read at start; GPU: `docker compose -f docker-compose.yml -f docker-compose.gpu.yml up -d` with `RENDER_GID` in `.env`. Not yet looked at against a real xrdp or agent: see the report of the build.
- Review fix: window bar polls are serialized (one in flight, one extra round after it); the probe pauses while the page is hidden and keeps a 30 s retry after the 12 fast tries until stop.
- Review fix: window bar app list is cached only after a successful reply (a failed call asks again on the next open of +).
- Review fix: window bar poll: an offline agent (or no reply) clears the bar, stops the 2 s poll and restarts the health probe.

## Session UI version 2 (branch old-feel, plan docs/PLAN-SESSION-UI.md, decision 16)
- User test 12 Dec, branch ut-session (faults 3, 5, 6, 10, 16, 17 of docs/USER-TEST-2026-12-12.md): the terminal fills the viewport like the desktop session (`rs-full`), its status box lies over the terminal (z-index), `xterm-csp.js` keeps xterm.js inside the CSP (adopted stylesheets, no inline style), the phone toolbar has a menu and the key bar scrolls with snapping; letter chips (`chipLetter`), readable action names in the key editor (`key-actions.js`) and an "Editing keys" sign; `cover.js` makes the page behind a session inert; 778 says "another connection" only when the server gives that reason. Node tests: `key-actions.test.mjs`, `cover.test.mjs`.
- Done: agent op `sysinfo` (`AgentPaths`, `SysInfo.Reduce` in `AgentDoor.cs`); three bands (`session-frame.js`, message line in the top band); info (`info.js`, `info-bar.js`, `sysinfo.js`: dot, `fps · ms · MB/s`, bars 75/90, poll 3 s, 30 s rest); computer (`pc-bars.js`: connection menu, icon buttons, taskbar); phone (`phone-bars.js`, `key-rows.js` v2 with `migrateRows`); clipboard sheet (`clip-sheet.js`).
- Old files now unused by the picture page: `menu.js`, `statusbar.js` (the terminal page does not use them either); the frame-rate and resolution menus are gone (stay on the connection's settings page).
- Tests: node `tests/frontend/session/{info,sysinfo,key-rows}.test.mjs`; xUnit `AgentDoorTests` (sysinfo).
- Looked at against the xrdp probe through `VaultShotHost` (its fake agent answers `/v1/host/sysinfo`); see the report of the build for what was not checked.

## What exists

- **Engine (slice A):** RDP/VNC display and SSH terminal in `src/Remote/Integrations/Display`, `Ssh` (moved 1:1 from JulOS); its tests in `tests/Remote.Tests/Engine`.
- **JulOS client (slice B):** `Integrations/JulOs/`: `IJulOsDoors` / `JulOsClient` (vault list, get, put, delete with versions and a typed 409; hosts list; agent request, unused so far), `IJulOsLink` / `JulOsLink` (finds the connect key and the person's `sub`). 10 s limit, bounded answers, no redirects, no key or value in errors.
- **Connections (slice B):** `Data/Connections/` (`Connection` without secrets, `StoredConnection` with them, `ConnectionInput` that checks itself, `ConnectionJson` = vault entry `conn.<uuid>`, `v: 1`), `Logic/Connections/ConnectionBook` (list merged with the machines, read, save with version, delete, remember host key or certificate), `Service/Connections/` (`ListConnections`, `ReadConnection`, `SaveConnection`, `DeleteConnection`, `ConfirmHostKey`, `RememberCertificate`; all `Op.Execute`, permission `remote.use`, none a tool).
- **Pages (slice C):** `/connections` (grouped by machine, agent state, search), `/connections/new`, `/connections/{id}`, `/connections/{id}/delete`; `/session/{id}` (picture, workspace Remote) and `/session/{id}/terminal` (workspace Terminal), each leading to the other when the kind differs; `/settings/remote` (the `SettingRule`s: keep seconds, max sessions, RDPGFX, drive folder); `/` leads to `/connections`. Without JulOS the pages say so and link to `/settings/connect`. No migrations, no tables.
- **Session doors:** `POST /api/remote/ticket` (`OpenSession`), `GET/POST /api/remote/kept…` (list, take, end), the WebSockets `/api/remote/screen` and `/api/remote/ssh` and the download `/api/remote/clip/{ticket}`; the three raw ones are in `RawDoors` (`SessionDoors`): session cookie, same origin, permission `remote.use`, and the one-time ticket made for exactly this person and this session of the app (`Tickets<T>`, 30 s). The login goes into the ticket in server memory only; the answer holds kind, size, layout. Host key and certificate trust: `TrustWriter` through `ConfirmHostKey` / `RememberCertificate`.
- **Browser part:** `Pages/Sessions/*.js` (stream, terminal, codecs, audio, link health, status bar, vendored xterm 6) moved from JulOS; `SessionPage.js`, `TerminalPage.js`, `session-core.js`, `i18n.js` are written new. Texts of scripts come from `#rs-texts` (`SessionTexts`: keys `rs.js.*`, `rs.o.*`, `err.*`).
- Tests: `Connections/` (47, no network), `Sessions/` (ticket one-time, bound to person and session, expiry; planner holds the secret only in the ticket; pages without script and with JulOS in memory; doors refuse without session or ticket; the ticket answer holds no secret), page budgets.

## Slice D

- **SSH key login:** `SshConnectOptions.PrivateKey/Passphrase` (from the vault entry, only into the ticket); `SshNetSession.BuildAuthMethods`: key first, then password and keyboard-interactive when a password exists. An unreadable key or wrong passphrase is `LogonFailed` with no secret in the text; the options never print their secrets.
- **Touch (picture):** `touch-gestures.js`, `touch-ui.js`, `touch-settings.js` (sheet, DOM), `touch-session.js` (does what a gesture says: click, drag, scroll, zoom of the view); modes tablet, mouse, touchpad. The button "Touch" shows on coarse pointers. Key rows: `key-rows.js` (groups, bar, hold keys, own keys with editor, templates). Both kept in this browser (decision 6). The terminal's own bar (hold keys, program keys) was already moved.
- **Files:** picture: `remote-send.js` + `clip-send.js` (pick, photo, paste, drop; a single picture as BMP; limits from the server). Terminal: `term-upload.js` over the terminal socket (messages 6 to 9, `SshProtocol`), the server writes with SFTP on the session's login (`ISshSession.UploadAsync`, temp name then rename, overwrite asked after `exists`). Setting `remote.terminal_upload`, off by default; 100 files, 2 GB each.
- **Programs:** the engine and form were moved in A and C; the list now shows the program beside the kind.
- Tests: `SshKeyAuthTests`, planner with a key, relay upload (chunks, refused names and folders, off, short file, exists).
- Not run: a real SFTP server and a real touch device (no sshd, no phone here); gestures and uploads were only built and parsed, not driven.

## How the person gets to JulOS

The person signs in through JulOS (`users.hub_sub` is the `sub`), then connects JulOS at `/settings/connect` as the hub, with the extra rights `vault`, `hosts`, `agent` that the app declares in `HubScopes` (base 2.0.0-dev.28, decision 416). `JulOsLink` finds the row of kind hub, and `AppConnections.GetAsync(its origin)` opens the one key with the granted rights. Missing either: `julos.missing`. Right `vault` absent: `julos.scope`. Without `hosts` the list still works, with no machines.

## Not verified / open

- Never run against a real JulOS, a real RDP, VNC or SSH machine (none here; no `sshd`, no H.264 encoder on this machine, so the picture answers `session.no_picture`). Checked in a browser against JulOS in memory: the pages, the scripts load without errors, the login form, the unreachable-target messages, the doors (bad ticket refused, good ticket opens once, the same again refused). The picture, the terminal text, the clipboard, sound, resolution change and reconnect were not run.
- Base ask: the page policy is `style-src 'self'`; xterm's DOM renderer writes `<style>` elements and a style attribute, which the browser blocks (8 reports on the terminal page). With the WebGL renderer the text is drawn anyway; without WebGL it would not be. JulOS allowed inline styles. The base needs a way (a nonce, or a terminal part) before this is safe.
- Base ask: vendored scripts (xterm) live as page files named by file name only (`assets/p/<name>`); a base way for a vendored library would be cleaner.
- Not ported: MCP/AI parts, the rest in docs/IDEAS.md.
- `check.sh --quick`: file rules green; the tests step needs Docker (not here), so the whole test project was run by hand.

## Stopped 2026-12-08 (owner's "stop")
- Work halted on the owner's word. PR #2 (branch `claude/project-thread-7sqg6w` -> `dev`) holds slices A to D.
- CI on the PR's head (5e2ed13) was red on two timing tests (`SshRelayTests.Limits_apply_per_user...`, `ClipboardTransferTests.A_cancelled_transfer...`). Commit 602a1be fixes them in the tests (answer the close handshake, longer bounds, a lock on the shared list); local full run 1772 passed twice. Not pushed yet.
- Next when work resumes: push, watch CI, then a real check on the dev machine (Docker, real RDP/VNC/SSH, phone).

## Vault step 1 (Vaultwarden in the browser, no UI yet)

- Browser modules in `src/Remote/Pages/Vault/` (decisions 7 and 8): `kdf.js` (PBKDF2, Argon2id through the vendored hash-wasm, login hash, stretched key), `encstring.js` (EncString type 2), `api.js` (prelogin, login with the typed 2FA answer, refresh, sync), `vault.js` (unlock, logins and notes, `lock()`), `totp.js`, `match.js` (which items fit a connection). No DOM, no server code, no settings, no page yet.
- Tests: `node --test "tests/frontend/**/*.test.mjs"` (node 22 needs the glob; the plain directory form does not work). Vectors from the Bitwarden SDK (PBKDF2, Argon2id, stretched key), RFC 6238, RFC 5869, the Argon2 project; the rest is built with `node:crypto`.
- Open for the next steps: the page policy blocks WASM and `connect-src` to the Vaultwarden (base change asked separately); Vaultwarden must allow the app's origin (CORS); organisation items (`orgs`), card/identity items and the new blob format are skipped and listed in `vault.skipped`; the modules are not yet linked from any page (`h.Use`); the public-suffix list is replaced by a small rule in `match.js`; nothing was run against a real Vaultwarden.

## Vault step 2 (lock and unlock, no UI yet)

- `Pages/Vault/devicekey.js` (the non-extractable AES-GCM device key in IndexedDB, `wrap`/`unwrap`, `forget`), `lock.js` (`VaultLock`: session across page loads with an idle lock time of 1, 15, 60 minutes, "browser" or "never"; PIN; biometric through WebAuthn PRF; restart rule; wipe on another account) and two small additions to `vault.js` (`unlock(..., { onRawKey })` and `unlockWithUserKey(raw)`). Decision 9. No DOM, no server code, no settings page yet; nothing links the modules from a page.
- Tests: `devicekey.test.mjs`, `lock.test.mjs`, one more in `vault.test.mjs` (same command as step 1). Storage, clock, key store and the passkey are fakes; the PRF fake derives its bytes from a device secret and the salt, as an authenticator does.
- Not verified, assumed: the real WebAuthn PRF behaviour (which browsers and authenticators return `prf.enabled` and a result on `create()` or only on `get()`, and that the same salt gives the same bytes), the real IndexedDB storage of a `CryptoKey` (`idbKeyStore` is not run in node), `sessionStorage` per tab (a new tab may need the master password), and two tabs creating the device key at the same moment (the last one wins, the other sees a locked vault). The PIN counter lives in the entry; it stops a person at the keyboard, not script on the page.
- Open: a key rotation of the account (new account key) is not detected; the entries of the old key would open a vault whose items then fail to decrypt (listed in `vault.skipped`). A master password change keeps the key and is fine. The modules `devicekey.js` and `lock.js` need unique file names across `Pages/` (they are).


## Base copy 2.0.0-dev.49 and vault step 3 (server side, no UI of the vault yet)

- The copy of the base is 2.0.0-dev.49 (taken from the base's `dev` with `sync-base.sh --head`, as no tag of a dev release exists). Nothing in the app had to change for it. The whole test project (1772 passed, 101 skipped for real RDP/VNC/SSH hosts and the H.264 library) and the 63 node tests were green on it.
- `remote.vault.address` (`Data/Vault/VaultSettingRules.cs`, decision 10): the Vaultwarden's https origin, empty = vault off, edited on `/settings/remote` in a second card "Vault" under the same Save. `Logic/Vault/VaultAddress.cs` holds it in memory for `BaseAppOptions.ConnectSources`; `AllowWasm = true`. Every page of the app now carries `'wasm-unsafe-eval'` and, when set, `connect-src 'self' <origin>`. This closes the base asks of decisions 7 and 8 on the server side.
- Tests: `tests/Remote.Tests/Vault/VaultAddressTests.cs` (the rule, the policy of a page with and without an address, saving the page, a wrong address at its field).
- Not verified: the page in a browser (375 px and wide, light and dark, with and without script); a real Vaultwarden and its CORS; the walkthrough and Docker.

## Vault step 3 (the interface)
- A "Tresor" button in the toolbar of the session page and of the terminal, only when `remote.vault.address` is set (`data-vault`, `data-host`, `data-port`, `data-vault-item` on the page root). Popover of 360 px: locked (e-mail per device, master password, 2FA code, PIN, fingerprint), suggestions ("Passend zu <host>", the remembered item first), all entries (search, chips), detail (fields, TOTP with seconds, hidden fields masked, "Für <Verbindung> merken"), right-click and ⋯ menu. Main action types the password and copies the 2FA code with a toast. Editing is a disabled pencil.
- Files: `Pages/Vault/vault-session.js` (login, cache, tokens), `vault-ui.js`, `vault-device.js` (card "Tresor auf diesem Gerät" on `/settings`, needs script), `vault-type.js` (the typed text), `vault-i18n.js`, `vault-icons.js`, `VaultTexts.cs`; `Sessions/stream.js` `typeText`; the RDP encoder `RdpClient.FastPathInput/SlowPathInput/UnicodeEvent`. Decision 11.
- Tests: `node --test "tests/frontend/**/*.test.mjs"` (78), `Engine/Stream/TypedTextTests`, `Connections/ConnectionBookTests` (vault item), `Vault/VaultItemTests` (two people). Full C# run: 1804 passed, 102 skipped (no libopenh264), 0 failed.
- Looked at running (TEST-02): `tests/Remote.Tests/Dev/VaultShotHost.cs` (app on a port, DEV ONLY), `tests/frontend/vault/dev-server.mjs` (fake Vaultwarden, https) and `shots.mjs` (Playwright, 1440x900 light plus 375 px): pictures in `design/bilder/remote-vault/`. The session page there has no picture (no RDP host), so the success toast was shot with the page's "connected" answer faked; the typed text `p^4´`~äÖß€` arrived intact at the target.
- Not verified: a real Vaultwarden (CORS, 2FA providers, organisations), a real RDP/VNC/SSH host (and xrdp with Unicode events), WebAuthn PRF, IndexedDB across tabs, the pages without script, dark mode, Docker and the walkthrough (`base/tools/check.sh` was not run).
- Open: setting a PIN or fingerprint is possible only while the vault is open on this device; a "keyboard" icon in the base kit (drawn here, to be asked from the base).

## Vault step 4 (the phone)
- On a phone (<= 600 px or a coarse pointer) the vault is one row of 32 px pills over the picture, on the soft keyboard (`visualViewport`) or on the lower edge of the picture; tap = type password and copy the 2FA code, long press = menu (type user, copy user, copy password, copy 2FA, view, edit disabled); search pill, view and unlock (PIN pad, fingerprint key, master password) are bottom sheets; the row folds away and comes back from the "Vault" button. Terminal: the row comes up by itself at a password question (`looksLikePasswordPrompt`, tests) and goes after typing. Decision 12.
- Files: `Pages/Vault/vault-phone.js` (the row), `vault-phone-logic.js` (pure: phone test, row position, prompt detection, PIN digits), the sheets and the pad in `vault-ui.js`, `TerminalView.cursorLine` + `onOutput`, CSS and texts `vt.p_*`. Also fixed: the switch row of the PC detail (A5), the terminal key bar that the `.rs-stage > div` rule stretched over the whole stage on touch, the missing `err.connections.vault_item` texts.
- Tests: node 86 (8 new: `phone.test.mjs`), whole C# project 1804 passed, 102 skipped, 0 failed; `check-app.sh --head` clean. Pictures: `tests/frontend/vault/shots-phone.mjs` (Pixel 7, dark), `design/bilder/remote-vault/h-*.png`.
- Not verified: a real soft keyboard (the visual viewport is faked and the keyboard drawn in the pictures), a real touch long press and haptics, iOS (visualViewport and keyboard behaviour), the terminal text in a picture (xterm paints nothing in headless Chromium here; the buffer holds it and the detection ran), a real password prompt from a real host, a tablet with a coarse pointer, the pages without script, light mode on the phone, Docker, `base/tools/check.sh` (needs Docker and a stable base tag).

## Vault step 5 (editing)
- The pencil (detail) and "Bearbeiten" (menu, also on the phone) open a form in the same popover or sheet: name, user, password and 2FA secret (eye), addresses (add, remove, match type kept), notes, custom text and hidden fields (add, remove, edit; yes/no and linked fields untouched). Errors at once, "Gespeichert" toast, conflict text with "Neu laden". Decision 13.
- Files: `Pages/Vault/vault-edit.js` (pure: validation, request, self-check), `vault.js` (`raw`, `canEdit`, `beginEdit`, `replace`, `itemKey`), `api.js` (`updateCipher`), `vault-session.js` (`saveEdit`, `#patchCache`), the form in `vault-ui.js`, CSS `.vt-edit*`, texts `vt.e_*`, `vt.err.edit_*`, `vt.saved`; `vt.edit_soon` is gone.
- Tests: node 102 (16 new in `edit.test.mjs`: keeps unknown properties, node:crypto reads every new EncString, item key, history, conflict, self-check refusal with no request, cache after save, status mapping); fake Vaultwarden has `PUT /api/ciphers/{id}` with the revision check; whole C# project 1804 passed, 102 skipped; `check-app.sh --head` clean. Pictures: `tests/frontend/vault/shots-edit.mjs`, `design/bilder/remote-vault/e-*.png`.
- Not verified: a real Vaultwarden (the PUT, its CORS for PUT, the real error text), the official clients reading an entry saved here (especially `uriChecksum: null` on a changed address), master-password reprompt entries (not asked for), a real soft keyboard and touch, light mode on the phone, the pages without script, Docker and `base/tools/check.sh`.
- Open: new entries, delete, folders, password generator (not asked for); no history entry for changed hidden fields; an idle lock during a form drops the unsaved changes.

## Security review of the vault (Opus review, 10 Dec) and what was done
Fixed, one commit each (decisions 9, 11 and 13 changed where noted):
1. Locking in one tab now locks every tab: a tab that wrote or resumed a session treats a missing or expired entry as locked (touch, the timer, the `storage` event for the session and PIN entry, `storage.clear()`).
2. KDF floors (PBKDF2 >= 100000, Argon2id >= 2 rounds, 16 to 1024 MiB, 1 to 16 lanes) and the values of the last unlock are kept (`remote.vault.kdf`, numbers only); a weaker answer of the server is `vault.kdf_weaker` and nothing is derived or sent. "Dieses Gerät vergessen" resets it, which is the way to accept a deliberate downgrade.
3. Every device entry is bound to server origin + e-mail (SHA-256 of origin, newline, e-mail). **After this update the old entries (e-mail only) are invalid: each person unlocks once with the master password; PIN and fingerprint have to be set up again.** The IndexedDB cache of another origin is dropped when it is next read, not at once.
4. Typing: one check for RDP, VNC and SSH (`typedText`): control characters (newline, return, escape, tab) or more than 512 characters means nothing is typed (`vault.type_invalid`), never a part.
5. Clipboard: cleared 60 s after a copy, on lock and on leaving the page (`vault-clip.js`, decision 11 e).
6. A new PIN has 6 to 8 digits; older 4 and 5 digit PINs keep working until changed.
7. Address regexes are compiled once and patterns with nested repetition are refused (a 30 character host took 5.6 s with `^(a+)+$`).
8. Master password field: `autocomplete="off"`, name and id `vt-master`, `data-1p-ignore`, `data-lpignore`. Chrome may still offer to save the password for Remote: not verifiable here (no real Chrome profile).
9. The 2FA code of the toast is no longer in a data attribute.
Tests: `node --test "tests/frontend/**/*.test.mjs"` 122, each fix with a test that failed before. Not run: the C# tests (no C# touched except the texts), the interface in a browser after these changes (the pictures of `shots*.mjs` use the new field name but were not re-taken).

Open, NOT fixed here:
- `'wasm-unsafe-eval'` is on every page of the app (decision 10): needs a per-page `AllowWasm` in the base (CODE-07, not changed here).
- Domain matching uses the last two labels (three for `co.uk` and alike), no public suffix list (a list would be a package or a vendored file; `match.js` says so).
- Password-prompt detection in the terminal can be spoofed by the host's output. It only raises the pills; typing still needs a tap.
- The restart rule ("master password first after a browser restart") relies on `sessionStorage`; a browser's session restore may keep it.
- A script on the page can still use the device key while the vault is open (decision 9); PIN, session and the wrapped entries are no barrier against that.

## Chief notes 11 Dec (old feel)
- Agent move to JulOS next: steps in `docs/AGENT-MOVE.md`; the owner decides when.
- Store: `store/install.json` matches the docker app's contract, but no tag and no ghcr image exist yet (the running stack uses a locally built `dev-<sha>` image). First dev tag after the old-feel merge: `Directory.Build.props` must say the same version (`release.yml` checks it). The entry has no GPU yet (`devices: /dev/dri` is a store exception, `group_add` the render group of the machine).
