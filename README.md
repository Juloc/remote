# Remote

Remote opens your machines in the browser: a desktop (RDP or VNC) or a terminal (SSH), from your phone or any computer. It belongs to the JulOS family of apps and works with JulOS: your connections and their logins live in your JulOS vault, the list of machines comes from JulOS.

## What it does

- **One list of your machines.** Connections are grouped by machine, with the state of its agent (online or offline), a search, and a button for a new one.
- **Add, change and delete connections.** The form has only the fields of the kind you chose. A stored password or key is never shown again: leave the field empty to keep it.
- **Open a session in the browser.** A desktop with picture, sound, clipboard, keys such as Ctrl+Alt+Del, a choice of resolution and full screen; a terminal with copy, paste, search and font size. A session that loses its line is taken up again.
- **Your login stays on the server.** The browser gets a one-time ticket, never a password. A connection can also ask for the password each time; it is then used once and not stored.
- **First use is trusted knowingly.** The key of an SSH host and the certificate of an RDP machine are remembered at the first use; a change is shown with both values before anything is sent.
- **Use it like an app.** Install it on the home screen; it follows your light or dark setting and speaks German and English.

Without JulOS the app starts and signs you in, but there is nothing to list: it says so and leads you to connect JulOS (Settings, Connect).

## Install

You need Docker with Compose. In the folder of this repository:

```bash
docker compose up -d --build
```

```bash
docker compose logs app
```

Open `http://localhost:8080`. At the first start the setup asks for the setup code from the log, then creates the first account
(password, authenticator app, recovery codes). There is nothing to configure in files: the settings live in the app. Then connect JulOS in Settings, Connect: one connection to JulOS as the hub, with the rights `vault`, `hosts` and `agent` ticked.

For anything but this machine, put a reverse proxy with HTTPS in front and set its address in the app (Settings, Installation, trusted proxies). The desktop picture needs HTTPS (or localhost) in the browser.

**If nobody can sign in**, create an empty file `emergency` in the data folder and restart the app, `docker compose exec app touch /data/emergency && docker compose restart app`. Read the emergency code in the log, open `/emergency` within 30 minutes and make a new administrator. The file is deleted at the start and the code works once.

More in [docs/](docs/): the state of the work, the decisions, the notes on the third-party parts.
