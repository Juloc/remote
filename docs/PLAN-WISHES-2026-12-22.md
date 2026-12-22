# The owner's list of 22 December (his answers in the form)

Remote works on its own (decision 33, built). Then these, all wanted. One slice each, on a branch of its own, merged when the check on GitHub is green and it was looked at.

| # | Wish | What it means here | State |
|---|---|---|---|
| 1 | Two-finger zoom on from the start | `pinch: 'view'` is the default in `touch-gestures.js`; a device that still holds the old default gets it once | built |
| 2 | Big pictures made smaller before sending | a source between the client (RDP with a fixed size, VNC that cannot resize) and `ScreenStream` that scales the picture to what the browser shows, and more of it while the person zooms in; a desktop larger than the encoder takes opens too | built (decision 34) |
| 3 | The own keys the same on every device | the key rows (`rs.keyrows.v2`) kept per person on the server, phone and computer apart as today; replaces decision 6 for the rows, not for the touch settings | built (decision 35) |
| 4 | Faster VNC | the Tight encoding | built, with a fix for streams that broke |
| 5 | Fastest response | the level exists (short buffers, two pictures under way); missing: fewer colours (16 bit) for RDP | after 2 |
| 6 | Several monitors | RDP: the monitors in the client data and Display Control, one picture over all; the page opens one window per monitor (Window Management API where the browser has it) | after 5 |
| 7 | Sign in to a Mac | VNC security type 30 (Apple): Diffie-Hellman, MD5, AES. The key exchange would be written here with .NET's `BigInteger`: rule C-13 forbids own cryptography, so it needs the owner's yes first | waits for the owner |
| 8 | The login of a machine from JulOS | needs a door in JulOS (the login of a host for its owner's Remote) | waits for JulOS |
| 9 | The connection as a graph | the chart of base is being redone and no app draws its own (owner, 22 Dec): asked of base | waits for base |
| 10 | An agent of our own, also to help the family | an app on the machine that shows its real screen, without RDP and without an open port; help for a person who says yes on their own screen each time. A project of its own: a plan with its scope comes after 1 to 6 | plan later |
