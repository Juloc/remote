# RDPGFX: passing the server's H.264 pictures through

What it does: with the setting `remote.rdp_gfx` on (instance scope, off by default), the engine asks the RDP server for the graphics pipeline (RDPGFX). When the server sends H.264 pictures, they go to the browser as they are, with no decoding and encoding on this server (`ScreenStream.OnGfxFrame`). Without the setting, or when it does not work, the engine's own encoder makes the pictures.

The limits (all in `ScreenStream`):

- The switch to pass-through happens at the first key frame of the server; until then the own encoder is silent. If the server sends no key frame within 4 s (`GfxKeyWaitMs`), the session reconnects without RDPGFX.
- Pictures of the server cannot be skipped (each depends on the one before) and cannot pile up: at most 45 are pending (`MaxGfxPending`). A browser or line that falls further behind, or that confirms no picture for 5 s (`GfxAckStallMs`), also means a reconnect without RDPGFX.
- What the server paints before its first H.264 picture is let pass: xrdp draws its sign-in and "connecting" window itself (planar codec) and starts H.264 when the desktop is there. Until then the own encoder is silent. After 10 s without H.264 (`GfxPaintWaitMs`) the session reconnects without RDPGFX, so a person sees what the server shows. A desktop in RemoteFX (`WireToSurface2`) ends the pipeline at once: that server has no H.264. Painting in the middle of the stream ends it too.
- The reconnect is the same session on the server (same login, same desktop), only the picture path changes. The quality levels of message 31 have no effect while pictures pass through. A view in the background holds its confirmations back, so the server stops by itself.
- A server that gave no H.264 is not asked again for 30 minutes (`GfxSettings.AvoidFor`), because every try costs a second connection.
- The certificate of the target is checked again at that second handshake against what was saved by the first one (`CertificateTrust`).

A browser that comes back to a kept session needs a key picture, and RDPGFX cannot ask the server for one: the engine connects to the same desktop again, with the pipeline, because every connection starts with a key picture (well under a second against xrdp). A browser that asks again within 5 s of such a connection (`GfxAgainMs`) gets the own encoder. While no browser is there, pictures that are not confirmed end nothing.

Which Linux machines send H.264 (looked at 23 Dec 2026): the xrdp of Debian 13 (0.10.1) does not, it codes the desktop in RemoteFX, so the setting changes nothing there. xrdp 0.10.7 with xorgxrdp 0.10.5 from `trixie-backports` does (x264, in software on that machine), without any change to its configuration.

Decision: pass-through is optional and off by default, because it only helps when the server really sends H.264, and the own encoder with its window and line measurement (`LinkPacer`) is the better path on a slow line.
