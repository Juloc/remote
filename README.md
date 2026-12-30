# Remote

Remote opens your machines in the browser: a desktop or a terminal, from your phone or any computer. It works on its own: your connections and their logins are stored encrypted in the app. With JulOS connected, the machines and connections from there are added to the same list.

![A remote desktop open in the browser, with the View menu open: zoom, fit to the window, resolution and frame rate](docs/screenshots/session-menu-wide-light.png)

## What it does

- **One list of your machines.** Every connection in one place, grouped by machine or by your own folders, with its state (online or offline), a search, your own icon and order, and a button for a new one. A quick connect opens a machine without saving anything.
- **A desktop in the browser.** Picture, sound, clipboard, keys such as Ctrl+Alt+Del, a choice of resolution and full screen, all keys go to the session (in full screen also Esc and Alt+Tab), its own window if you like. A session that loses its line is taken up again, and one you left can be taken back on another device.
- **Files both ways.** Copy text, pictures, files and whole folders between your device and the machine, with progress; a folder arrives as a ZIP.
- **A terminal in the browser.** Tabs and split panes, copy, paste, search and font size, with the extra keys a phone keyboard lacks. A terminal in tmux comes back by itself after the line drops, and the files of the machine can be browsed and downloaded.
- **Your login stays on the server.** The browser gets a one-time ticket, never a password. A connection can also ask for the password each time; it is then used once and not stored. No connection can reach the server itself or its own networks, unless an administrator allows a network.
- **Trust is asked for once.** The key of an SSH host and the certificate of a desktop are remembered at the first use; a change is shown with both values before anything is sent. A desktop that was remembered and stops encrypting is not signed in to unless you say so.
- **Use it like an app.** Install it on the home screen; it follows your light or dark setting and speaks German and English.

## How it looks

Your connections, on a computer and on a phone:

![The list of connections](docs/screenshots/list-wide-light.png)

![The list of connections on a phone](docs/screenshots/list-phone-light.png)

Adding a connection: the form shows only the fields of the kind you choose. A stored password or key is never shown again.

![The form for a new connection, dark](docs/screenshots/new-wide-dark.png)

A terminal, and the menu of a desktop session on a phone:

![A terminal session](docs/screenshots/terminal-wide-light.png)

![The menu of a desktop session on a phone](docs/screenshots/session-sheet-phone-light.png)

## Install

You need Docker with Compose. In the folder of this repository:

```bash
docker compose up -d --build
docker compose logs app
```

Open `http://localhost:8080`. At the first start the setup asks for the setup code from the log, then creates the first account (password, authenticator app, recovery codes). There is nothing to configure in files: the settings live in the app. Then add your first connection: that is all it needs.

**With JulOS (optional):** connect it in Settings, Connect, with the rights `vault`, `hosts` and `agent` ticked. Your JulOS machines and connections join the list, and new connections are saved there. The ones you made before stay in the app.

**Backup:** save the volumes `data` and `db` together. The logins are encrypted with a key in `data`; without it nobody can open them.

For anything but this machine, put a reverse proxy with HTTPS in front and set its address in the app (Settings, Installation, trusted proxies). The desktop picture needs HTTPS (or localhost) in the browser.

**If nobody can sign in**, create an empty file `emergency` in the data folder and restart the app: `docker compose exec app touch /data/emergency && docker compose restart app`. Read the emergency code in the log, open `/emergency` within 30 minutes and make a new administrator.

## More

See [docs/](docs/) for notes for developers, [CHANGELOG.md](CHANGELOG.md) for what changed, and [docs/THIRD-PARTY.md](docs/THIRD-PARTY.md) for the third-party parts.
