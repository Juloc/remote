# RDPGFX: passing the server's H.264 pictures through

What it does: with the setting `remote.rdp_gfx` on (instance scope, off by default), the engine asks the RDP server for the graphics pipeline (RDPGFX). When the server sends H.264 pictures, they go to the browser as they are, with no decoding and encoding on this server (`ScreenStream.OnGfxFrame`). Without the setting, or when it does not work, the engine's own encoder makes the pictures.

The limits (all in `ScreenStream`):

- The switch to pass-through happens at the first key frame of the server; until then the own encoder is silent. If the server sends no key frame within 4 s (`GfxKeyWaitMs`), the session reconnects without RDPGFX.
- Pictures of the server cannot be skipped (each depends on the one before) and cannot pile up: at most 45 are pending (`MaxGfxPending`). A browser or line that falls further behind, or that confirms no picture for 5 s (`GfxAckStallMs`), also means a reconnect without RDPGFX.
- The reconnect is the same session on the server (same login, same desktop), only the picture path changes. The quality levels of message 31 have no effect while pictures pass through.
- A server that gave no H.264 is not asked again for 30 minutes (`GfxSettings.AvoidFor`), because every try costs a second connection.
- The certificate of the target is checked again at that second handshake against what was saved by the first one (`CertificateTrust`).

Known gap: a resume of a kept session (see `SESSION-KEEP.md`) in pass-through asks the encoder for a key frame, which falls back to the own encoder. Fixing it needs a probe against a real RDPGFX host (review of 13 Dec 2026, finding 4).

Decision: pass-through is optional and off by default, because it only helps when the server really sends H.264 (xrdp without x264 does not), and the own encoder with its window and line measurement (`LinkPacer`) is the better path on a slow line.
