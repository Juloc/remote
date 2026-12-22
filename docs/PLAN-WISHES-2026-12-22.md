# The owner's list of 22 December (his answers in the form)

Remote works on its own (decision 33, built). Then these, all wanted. One slice each, on a branch of its own, merged when the check on GitHub is green and it was looked at.

| # | Wish | What it means here | State |
|---|---|---|---|
| 1 | Two-finger zoom on from the start | `pinch: 'view'` is the default in `touch-gestures.js`; a device that still holds the old default gets it once | built |
| 2 | Big pictures made smaller before sending | a source between the client (RDP with a fixed size, VNC that cannot resize) and `ScreenStream` that scales the picture to what the browser shows, and more of it while the person zooms in; a desktop larger than the encoder takes opens too | built (decision 34) |
| 3 | The own keys the same on every device | the key rows (`rs.keyrows.v2`) kept per person on the server, phone and computer apart as today; replaces decision 6 for the rows, not for the touch settings | built (decision 35) |
| 4 | Faster VNC | the Tight encoding | built, with a fix for streams that broke |
| 5 | Fastest response | the level exists (short buffers, two pictures under way) and asks RDP for 16-bit colour at the next connect (decision 36) | built |
| 6 | Several monitors | RDP: the monitors in the client data and Display Control, one picture over all; the page opens one window per monitor (Window Management API where the browser has it) | engine built (decision 36); the page: BOTH, a window per monitor on a computer and switching between monitors in one window and on a phone (the owner, 22 Dec); he sees a draft first |
| 7 | Sign in to a Mac | VNC security type 30 (Apple): Diffie-Hellman with .NET's `BigInteger`, MD5 and AES of .NET. The owner allowed the exception to C-13 for this one sign-in (22 Dec), with tests; the picture stays unencrypted on the line, and the form says so | built (decision 37), not tried against a real Mac |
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

## How Remote looks from outside (the owner, 22 Dec in the evening; not built)

- **In JulOS:** the Remote icon opens the normal Remote app. Besides it there are shortcuts that open a terminal or a desktop on one certain server at once. They look a little different from the app and are easy to tell apart: with several terminals open one always sees which belongs to which server.
- **On its own:** the start page switches between a list and tiles; the open machines are tabs, at the top or on the left, as set.
- **In the taskbar (chosen on the clickable draft `plan-remote-ansicht`):** first the Remote icon, which opens the app, then one icon per pinned or open server. This replaces "one Remote icon only".
- **The mark of a machine, as drawn there:** a colour and a short label, a sign for terminal or desktop, the same in the shortcut, the taskbar, the title bar, the tab and the tile. He raised nothing against it, but was not asked about it by itself.
- **Not drawn yet:** where the windows of a remote computer (its programs) stand in the taskbar beside the server icons. On a phone there are no tabs, one changes over the name.

## Clipboard, dragging, thinking along, vault (the owner, 22 Dec late; not built, first a draft)

What is there today: text, pictures and files go both ways, only the last thing copied; files are dropped on the picture or the terminal; the file list of an SSH server downloads; Vaultwarden is opened in the browser and types a password; the terminal on a phone notices a password prompt.
He wants all of these:
- **Dragging:** from server to server (two file lists side by side), from and to the Files app in JulOS, out to the own computer (as far as the browser allows it, else the download button), and the target (server and folder) shown large before letting go.
- **Clipboard:** a history of the last texts, pictures and files with a preview, kept only until closing; one clipboard for all servers; pinned texts and commands on every device; passwords from the vault never enter the history and are cleared after a short time.
- **Thinking along:** one paste key that does the right thing (text is typed, a picture becomes a file with its path in a terminal, files go to the current folder); a menu that shows only what fits (a path, a link, text); the phone's key row changes with the program; a password is offered wherever a server asks for one.
- **Vault:** Vaultwarden stays the store; Remote gets a new, simpler view of it, the same on phone and PC.
