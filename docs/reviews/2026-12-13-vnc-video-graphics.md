# Review 2026-12-13: vnc-video-graphics

Branch `dev`, commit df7c8b7. Read-only review: nothing was built, run or tested.

Files read (under `src/Remote/Integrations/Display/`):

- `Vnc/RfbReader.cs`, `Vnc/RfbCanvas.cs`, `Vnc/VncDecoders.cs`, `Vnc/VncClient.cs`, `Vnc/VncClient.Connection.cs`, `Vnc/VncClient.Session.cs`, `Vnc/VncClient.Clipboard.cs`, `Vnc/VncDes.cs` (key setup and use only), `Vnc/VncClient.Input.cs` (allocations only)
- `Rdp/Orders/OrderReader.cs`, `OrderDecoder.cs`, `OrderDecoder.Primary.cs`, `OrderDecoder.Secondary.cs`, `OrderDecoder.Glyphs.cs`, `Canvas.cs`, `BitmapCache.cs`, `GlyphCache.cs`, `Rop.cs` (signatures)
- `Rdp/Graphics/BitmapDecoder.cs`, `BitmapTarget.cs`, `UncompressedBitmap.cs`, `PlanarDecoder.cs`, `InterleavedRleDecoder.cs`, `PointerDecoder.cs`, `Bgrx.cs` (palette lookups)
- `Video/ColorConverter.cs`, `I420Frame.cs`, `Mosaic.cs`, `H264Encoder.cs`, `OpenH264.cs` (loading, struct layouts), `EncoderSelector.cs` and `EncoderReport.cs` (disposal only)
- `Video/Vaapi/VaapiEncoder.cs`, `VaDevice.cs`, `VaapiBackend.cs` (handles, buffers, disposal only)

The RDP order and bitmap decoders (Orders, Graphics) are clean: every server length, count, cache id and index is checked, all drawing goes through one clip, and the arithmetic is done in `long` where it could overflow. I found nothing to report in the video encoders and the VA-API code either. Buffer sizes, `fixed` and pointer ranges in `ColorConverter`, `Mosaic` and `I420Frame` match the frame sizes. The OpenH264 output is copied within what the library reports. Every VA buffer, image, surface, context and config is destroyed on all paths.

## Findings

1. **The VNC password goes over the plain sign-in even when the server offers TLS (VeNCrypt)**
   - Where: `Vnc/VncClient.Connection.cs:131` (`ChooseSecurity`: with a password the order is `SecurityVnc, SecurityVeNCrypt, SecurityNone`).
   - Input: a server that offers both type 2 (VNC password) and type 19 (VeNCrypt with X509), which is the usual setup for TigerVNC and similar servers.
   - Result: the client picks type 2. Anyone on the network path sees the challenge and the DES response, which allows an offline search for the password (at most 8 characters, single DES). The whole session then runs unencrypted: keystrokes, the clipboard, and text typed from the vault (decision 11 d: vault passwords typed into the remote desktop). TLS was there and went unused. There is also no protection against downgrade: a man in the middle can strip type 19 from the list. That is inherent to RFB, but it is no reason to prefer the weaker type when both are offered. `docs/DECISIONS.md` has no decision on this order.
   - Severity: medium. Sure (the order is in the code, and its comment says so on purpose).

2. **A VNC server can make Remote allocate up to 320 MB per 12-byte rectangle by switching the desktop size back and forth**
   - Where: `Vnc/VncClient.Session.cs:113-115` and `:217-232` (`Resize`), `Vnc/VncClient.Connection.cs:328-338` (`Allocate`: a new `Framebuffer` and a new `RfbCanvas`, each up to 40 M pixels × 4 bytes).
   - Input: one FramebufferUpdate with up to 65,535 DesktopSize pseudo-rectangles (encoding -223, 12 bytes each, no payload) that alternate between 8192 × 4882 and 8190 × 4882. Every one passes `SizeOk` and differs from the size before.
   - Result: each one allocates and zeroes two arrays of about 160 MB on the large object heap, calls `_handler.Resized` (the stream rebuilds what depends on the size) and queues a full update request. About 800 KB from the server cost minutes of CPU and heavy GC and memory pressure. That hits every person and app on the shared host, not only this session. Nothing limits how often the size may change.
   - Severity: medium. Sure about the allocation path. The cost of `Resized` in `ScreenStream` was not checked.

3. **A ZRLE run length overflows `int` and gets past the tile check**
   - Where: `Vnc/VncDecoders.cs:419-430` (`RunLength`, unchecked `length += next`) and `:435` (`done + run > tw * th`). The project does not turn on `CheckForOverflowUnderflow`.
   - Input: a ZRLE tile with RLE and no palette. The first run paints one pixel (`done = 1`). The next run is about 8.4 M bytes of `0xFF` followed by `0x7E`, so `run = int.MaxValue`. In the zlib stream these 8.4 MB compress to a few KB, well under `MaxCompressed`.
   - Result: `done + run` wraps to a negative number, the check passes, and `Paint` writes pixels row after row below the tile through the rest of `_back.Pixels` until the array index runs out. Then an `IndexOutOfRangeException` leaves `RunAsync`, which catches only the protocol and I/O types. Memory stays safe (a managed array), but the picture below the tile is overwritten and the session ends with an unexpected exception instead of the "sent something Remote does not understand" message. With a run that wraps further (negative), nothing is painted and nothing breaks.
   - Severity: low. Sure.

4. **A damaged extended clipboard ends the VNC session with a raw exception, and a short one ends it silently**
   - Where: `Vnc/VncClient.Clipboard.cs:93-104` (`ZLibStream.ReadExactly` on server data, no catch) and `Vnc/VncClient.Session.cs:32` and `:39`.
   - Input: an extended clipboard "provide" message (flags `ActionProvide | FormatText`) whose zlib data is (a) damaged, which gives `InvalidDataException`, or (b) shorter than its own length field, which gives `EndOfStreamException`.
   - Result: (a) the `InvalidDataException` leaves `RunAsync` unwrapped, so the session ends like in finding 3 and not with the client's `RdpException`. (b) `EndOfStreamException` is caught as "the server hung up", so a protocol fault ends the session silently as a normal close. Clipboard text from the server is optional, and one bad message should at most lose that text.
   - Severity: low. Sure.

## Notes (not findings)

- `VncDes` is used only for the classic sign-in, with the key derived as the protocol requires (first 8 Latin-1 characters, bits reversed). I see no misuse beyond what finding 1 says about choosing it.
- Server text reaches the person in `RdpException` messages: refusal reasons in `VncClient.Connection.cs:112, 121, 188-189`, and the protocol messages. Whether that text is shown safely as plain text depends on the relay and the page, which were outside this area.

## Verification

Read-only check on `dev` (no build, no test run).

1. owner (medium) — The order is deliberate and pinned by a test: `Vnc/VncClient.Connection.cs:128-131` (comment and order) and `tests/Remote.Tests/Engine/Vnc/VncClientTests.cs:204` (`{19, 2}` with a password must give 2). The weakness is real (DES challenge open to an offline search, session in clear), but preferring 19 is not a plain fix: once type 19 is chosen there is no way back to type 2 in the same connection, and `ChooseVeNCrypt` (`:296-324`) throws when the server's VeNCrypt offers only anonymous-TLS sub-types, so servers that work today would fail unless the client reconnects with type 2; it also brings the certificate prompt (`:235-260`, trust on first use) to every such VNC connection. `docs/DECISIONS.md` has no entry. The owner decides: prefer VeNCrypt X509 when offered (with a reconnect to type 2 when its sub-types do not fit, and the certificate prompt), or keep the classic sign-in first and record that in `DECISIONS.md`.
2. confirmed (medium) — `Vnc/VncClient.Session.cs:112-114` calls `Resize` for each DesktopSize rectangle; `:217-232` only skips an equal size; `Vnc/VncClient.Connection.cs:326-336` and `Vnc/RfbCanvas.cs:11` allocate two fresh arrays of `w*h*4` (8192 x 4882 = 39.99 M pixels, passes `SizeOk` at `:18`, about 160 MB each). The open point is settled: `ScreenStream.cs:993-1003` (`Resized`) is cheap, it only stores a pending size that the encode loop takes once (`:1613-1633`), so the cost is the 320 MB of fresh, zeroed memory per 12-byte rectangle plus one full update request each (`Connection.cs:380-388`). Fix: keep the two buffers' capacity and allocate only when the new size needs more pixels than they hold (never shrink; at most one allocation up to `MaxPixels` for the whole session); the readers already address the framebuffer with `Width * 4` as the stride (`ScreenStream.cs:1248`, `:1357`), so a larger array is safe. Touches `Vnc/VncClient.Connection.cs` (`Allocate`), `Vnc/RfbCanvas.cs` (size from a reusable array, stride from the width), and a test in `tests/Remote.Tests/Engine/Vnc/VncClientTests.cs` that alternates two sizes and checks the arrays stay the same.
3. confirmed (low) — `Vnc/VncDecoders.cs:419-430` sums the run unchecked (1 + 255 x 8,421,504 + 0x7E = `int.MaxValue`), no project sets `CheckForOverflowUnderflow`, and nothing caps the inflated bytes `Pieces` reads (`MaxCompressed`, `:272`, limits only the compressed size). With `done = 1`, `done + run` at `:435` wraps to `int.MinValue`, the check passes and `Paint` writes past the tile until `IndexOutOfRangeException`, which `RunAsync` (`Vnc/VncClient.Session.cs:31-41`) does not wrap. Fix: give `RunLength` the pixels still left in the tile and throw `VncProtocolException` as soon as the sum exceeds it (which also ends the loop of 255 bytes early), and do the check in `Paint` in `long`. Touches `Vnc/VncDecoders.cs` and a test with an oversized run in `tests/Remote.Tests/Engine/Vnc/`.
4. confirmed (low) — `Vnc/VncClient.Clipboard.cs:93-104`: `ZLibStream` throws `InvalidDataException` on damaged data and `ReadExactly` throws `EndOfStreamException` on short data; `RunAsync` (`Vnc/VncClient.Session.cs:31-41`) lets the first escape unwrapped and treats the second as a normal hang-up. The message body was already read in full (`:45`), so the stream stays in step. Fix: catch both around the decompression in `ExtendedClipboard`, drop that clipboard text and write one log line, so the session goes on. Touches `Vnc/VncClient.Clipboard.cs` and a test with a damaged and a short provide message in `tests/Remote.Tests/Engine/Vnc/VncClientTests.cs`.
