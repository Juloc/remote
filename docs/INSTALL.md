# Running Remote

At the first start the setup asks for the setup code from the log, then creates the first account (password, authenticator app, recovery codes). There is nothing to configure in files: the settings live in the app. Then add your first connection: that is all it needs.

**With JulOS (optional):** connect it in Settings, Connect, with the rights `vault`, `hosts` and `agent` ticked. Your JulOS machines and connections join the list, and new connections are saved there. The ones you made before stay in the app.

**Backup:** save the volumes `data` and `db` together. The logins are encrypted with a key in `data`; without it nobody can open them.

For anything but this machine, put a reverse proxy with HTTPS in front and set its address in the app (Settings, Installation, trusted proxies). The desktop picture needs HTTPS (or localhost) in the browser.

**If nobody can sign in**, create an empty file `emergency` in the data folder and restart the app: `docker compose exec app touch /data/emergency && docker compose restart app`. Read the emergency code in the log, open `/emergency` within 30 minutes and make a new administrator.

Third-party parts: [THIRD-PARTY.md](THIRD-PARTY.md).
