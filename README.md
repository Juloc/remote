<p align="center"><img src="docs/pictures/head.webp" alt="Remote: your computer's screen, in any browser"></p>

<p align="center">
  <a href="https://github.com/Juloc/remote/releases"><img src="https://img.shields.io/github/v/release/Juloc/remote?include_prereleases&display_name=release&label=release&color=6a48e8" alt="Newest release"></a>
  <img src="https://img.shields.io/badge/.NET-10-512bd4?logo=dotnet&logoColor=white" alt=".NET 10">
  <img src="https://img.shields.io/badge/PostgreSQL-18-4169e1?logo=postgresql&logoColor=white" alt="PostgreSQL 18">
  <img src="https://img.shields.io/badge/Docker-ready-2496ed?logo=docker&logoColor=white" alt="Runs in Docker">
  <a href="https://github.com/Juloc/JulOS"><img src="https://img.shields.io/badge/part_of-JulOS-8b6fe0" alt="Part of JulOS"></a>
</p>

<p align="center">
  <a href="#install-it">Install</a> ·
  <a href="https://github.com/Juloc/remote/releases">What is new</a> ·
  <a href="https://github.com/Juloc/JulOS">JulOS</a> ·
  <a href="https://github.com/Juloc/remote/issues">Something is wrong?</a>
</p>

## Sit at home, from anywhere

Open your PC in the browser, with sound, full screen and every key.

![The desktop of a computer in the browser](docs/pictures/desktop.webp)

## A terminal that waits for you

Lose the connection, come back, and go on where you were.

![A terminal in the browser](docs/pictures/terminal.webp)

## Drag a file in, take a file out

Copy and paste works too, in both directions.

![The files of this device and of the computer side by side](docs/pictures/files.webp)

## Even on the phone

With the keys a phone is missing.

<img src="docs/pictures/desktop-phone.webp" width="49%" alt="A desktop on a phone with extra keys"> <img src="docs/pictures/terminal-phone-dark.webp" width="49%" alt="A terminal on a phone with extra keys">

## At home in JulOS

<a href="https://github.com/Juloc/JulOS"><img src="docs/pictures/julos.webp" alt="Part of JulOS: your own desk in the browser, one sign-in for all your apps"></a>

Remote opens in a window on your JulOS desk, next to your mail, your files and everything else. You sign in once. It also runs fine on its own.

## Install it

Open the store in [JulOS](https://github.com/Juloc/JulOS), choose Remote and press Install.

Without JulOS, all you need is Docker and one file:

```bash
curl -O https://raw.githubusercontent.com/Juloc/remote/main/docker-compose.yml
docker compose up -d
docker compose logs app
```

Open `http://localhost:8080` and type in the setup code from the last command.

To update, run `docker compose pull` and then `docker compose up -d` again.

JulOS connection, a reverse proxy and backups: [docs/INSTALL.md](docs/INSTALL.md).
