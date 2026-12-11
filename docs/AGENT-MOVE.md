# Moving the agent from the old JulOS to JulOS next

The window bar of a session (the remote machine's own taskbar) asks the agent on that machine through JulOS: Remote calls the agent door of its hub (`POST /api/agent/v1/hosts/{host}/request`, scope `agent`), JulOS forwards it over the agent's one link. An agent has exactly one link. Today the agents on the owner's machines are enrolled with the old JulOS (0.37), so JulOS next answers `no_agent` and Remote shows no window bar.

The agent program is the same on both sides (`julos-agent.py` 0.13.0, the same doors `/api/agent-link/enroll` and `/api/agent-link`). Moving it is a new enrolment, nothing is reinstalled by hand.

## On hold

The owner wants two agents per machine (one for the remote desktop in the session, one for the machine as a system service) instead of the one agent described below; the JulOS side decides how. These steps wait for that.

## One agent per machine (today)

There are no separate "remote" and "machine" agents any more: since agent 0.7.0 one agent runs per machine. On a machine with a desktop it runs in desktop mode inside the graphical session (the one Remote shows, e.g. the xrdp session) and gives the window bar, programs, clipboard AND the machine functions; on a server without desktop it runs in host mode (machine functions only, no window bar). If a machine still has both an old host agent and a desktop agent, the installer stops and says which one to remove (`--host --uninstall`).

## What happens when one machine moves

- JulOS next knows the agent of the machine; Remote can show its windows (after the old-feel branch is deployed).
- The old JulOS loses that agent: its remote desktop has no window list and no apps for that machine any more; the picture itself (RDP/VNC) keeps working there.
- Moving back is the same steps on the old JulOS.

## Steps (on each machine, by the owner)

1. **In Remote:** open `/settings/connect`. The JulOS connection must list the right "Agent". If it does not, connect JulOS again and allow `vault`, `hosts`, `agent`.
2. **In JulOS next:** open "Rechner" (`/hosts`) and pick the machine that the Remote connection belongs to (the connection form shows it). Missing: "Neuer Rechner", then choose it in the Remote connection. Press "Agent koppeln". The page shows one command once (valid for a short time, a newer code ends an older one).
3. **On the machine:** paste the command into a terminal of your own account. It downloads the installer from JulOS next, checks it and asks sudo for your password itself. An installed agent is updated in place and enrolled with the new code; its permission file stays as it is.
4. **Check:** JulOS next shows the machine's agent as connected; the old JulOS shows it offline.

A host agent (server without desktop) moves the same way; only its window bar does not exist.

## Not done here

- Nothing was run on a real machine from this note; the steps follow `julos/next/docs/AGENT-DOOR.md`, `docs/HOSTS.md` and `AgentFiles/install-agent.sh` of JulOS next.
