# Moving the agents from the old JulOS to JulOS next

The window bar of a session (the remote machine's own taskbar, its programs and its load) asks the agent on that machine through JulOS: Remote calls the agent door of its hub (`POST /api/agent/v1/hosts/{host}/request`, scope `agent`), and JulOS forwards it to the right agent. Today the agents on the owner's machines are enrolled with the old JulOS (0.37), so JulOS next answers `no_agent` and Remote shows no window bar.

**When:** these steps are for the owner to run once JulOS next dev (v1.0.0-dev.1 or later, agent 0.14.0) is live. Nothing here has been run against a real machine yet; the JulOS side checked its installer only in a dry run.

## Two agents per machine

- A machine **with a desktop** has two agents:
  - **System** (role `host`): a sandboxed system service. It answers `/v1/host/*` (system values, updates, logs, services, Docker, disks, reboot), is the only one that reaches the root helper, and gets the permission words (`--allow`).
  - **Desktop** (role `desktop`): runs in the person's graphical session (the one Remote shows, e.g. the xrdp session). It answers the window bar, programs, clipboard, photo and file.
- A server **without a desktop** has only the system agent (no window bar).
- JulOS routes by path: `/v1/host/*` to the system agent, everything else to the desktop agent. Remote's door needs no change: the window bar and the programs go to the desktop agent, the load numbers (`/v1/host/sysinfo`) to the system agent. So a session shows its load only once the system agent is enrolled (or while an old single agent still answers both).
- An old single agent (0.7 to 0.13) still answers both kinds only while the machine has **no** system agent enrolled at all. As soon as the system service is enrolled, host requests go only to it.

## What happens when one machine moves

- JulOS next knows both agents of the machine; Remote shows its windows and load.
- The old JulOS loses that machine's agent: its remote desktop has no window list and no apps for that machine any more; the picture itself (RDP/VNC) keeps working there.
- Moving back is a new enrolment on the old JulOS.

## Steps (on each machine, by the owner)

1. **In Remote:** open `/settings/connect`. The JulOS connection must list the right "Agent". If it does not, connect JulOS again and allow `vault`, `hosts`, `agent`.
2. **In JulOS next:** open "Rechner" (`/hosts`) and pick the machine the Remote connection belongs to (the connection form shows it). Missing: "Neuer Rechner", then choose it in the Remote connection. Press "Agent koppeln" and set the ticks (what the system agent may do). The page shows one command once, with two one-time codes (`--code-host … --code-desktop …`; a machine without a desktop uses only the first). The codes are valid for a short time; a newer code ends an older one.
3. **On the machine:** paste the command into a terminal of your own account (inside the desktop session for a machine with a desktop). It downloads the installer from JulOS next, checks it and asks sudo for your password itself. It installs the system service and the session agent. An old single agent is switched to the desktop role, and the system service is added beside it; the installer hands the codes to the agents through stdin.
4. **Check:** the machine's page in JulOS next shows two lines, System and Desktop, both connected (a server only System). In Remote, a session on that machine shows its window bar and load. The old JulOS shows the agent offline.

## Not done here

- Nothing was run on a real machine from this note. The steps follow JulOS `next/docs/PLAN-TWO-AGENTS.md` (decision 93), `next/docs/HOSTS.md`, `docs/HOST-AGENT.md` and `next/src/JulOS/AgentFiles/install-agent.sh` as of JulOS v1.0.0-dev.1.
