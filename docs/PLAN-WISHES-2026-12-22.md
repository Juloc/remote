# Wishes of 22 December that are not built yet

From the owner's list of 22 December (his answers in the form), what is still missing; the built ones are in `docs/DECISIONS.md`. One slice each, on a branch of its own.

| # | Wish | What it means here | State |
|---|---|---|---|
| 6 | Several monitors | RDP: the monitors in the client data and Display Control, one picture over all; the page opens one window per monitor (Window Management API where the browser has it) | engine built (decision 36); the page: BOTH, a window per monitor on a computer and switching between monitors in one window and on a phone (the owner, 22 Dec); he sees a draft first |
| 8 | The login of a machine from JulOS | needs a door in JulOS (the login of a host for its owner's Remote) | waits for JulOS |
| 9 | The connection as a graph | the chart of base is being redone and no app draws its own (owner, 22 Dec): asked of base | waits for base |
| 10 | An agent of our own, also to help the family | an app on the machine that shows its real screen, without RDP and without an open port; help for a person who says yes on their own screen each time. A project of its own: a plan with its scope comes after 1 to 6 | the owner's answers of 22 Dec: help first (a yes each time), then the own computers (installed); Windows first, then Android and iPhone (watching only), Mac last of all |

## Several monitors: what the page needs

Built in the engine: `RdpOptions.Monitors` for a connect, `ScreenStream.SetMonitors` during a session. The picture stays ONE, the rectangle around all monitors (limit for 4K: decision 36). Not tried against a real Windows.

- Asking: where the browser has the Window Management API (Chromium on a computer, after the person allows it), `getScreenDetails()` gives each screen's place and size; a new message carries them, the server checks them (even widths, one primary at 0,0). Without it: "add a monitor" by hand, placed to the right.
- A: one window per monitor, opened from the first one (`window.open` on the same origin); only the first holds the WebSocket and the decoder.
  - A1: the first window draws each monitor's rectangle of the decoded frame into the others' canvases (`drawImage`): one decode, simple; needs the first window open and not throttled in the background.
  - A2: frames go to the others by `postMessage` (a cloned `VideoFrame`) and each draws its own part; smoother, more code.
- B: one window in full screen over all screens: browsers do not allow it. C: one window with tabs "monitor 1, 2" that shows one part at a time: works on phones too, shows one at once.
- Input: each window adds its monitor's place (minus the rectangle's left and top) and the scale to the pointer, and passes keys to the first window; pressed keys are released when a window loses focus.
- A window that closes: after a short grace (a reload) the layout is sent without it and its programs move; closing the first ends all views, the session is kept as today.
