# Review: display-core (13 Dec 2026, commit df7c8b7)

Files read (all under `src/Remote/`):

- `Integrations/Display/`: `AudioBridge.cs`, `CertificateTrust.cs`, `ClipboardBridge.cs`, `ClipboardOptions.cs`, `ClipboardZip.cs`, `GfxSettings.cs`, `IScreenSource.cs`, `LinkPacer.cs`, `PcmResampler.cs`, `PictureWindow.cs`, `ScreenProtocol.cs`, `ScreenRelay.cs`, `ScreenStream.cs`, `ScreenTarget.cs`, `SendQueue.cs`, `StreamQuality.cs`, `Refine/TilePng.cs` (first part), `Refine/TileRefiner.cs`
- `Integrations/ClipboardNames.cs`
- For context only (grep or a few lines): `Logic/Sessions/SessionPlanner.cs` (`Plan`, where the trust is built), `Logic/Sessions/TrustWriter.cs`, `Integrations/Display/Rdp/RdpClient.Connection.cs` (the TLS callback), `Rdp/Channels/AudioInputChannel.cs` and `SoundChannel.cs` (format checks), `Rdp/Channels/ClipboardChannel.cs` (data response and file request checks), `Video/ColorConverter.cs` (`BgrxToI420` clipping), `Pages/Sessions/stream.js` (`sendClipboardText`), `docs/DECISIONS.md` (grep only: RDPGFX, certificate)

Checked and clean: certificate trust (a changed certificate passes only when the browser posted exactly the presented fingerprint, checked in the TLS callback before credentials; saved only after a good login, through `TrustWriter` as the person); session ownership in the relay (resume by token, take by handle, list, find and end all compare the owner; unknown, ended and foreign give the same answer; retired tokens answer "taken" only to the owner); browser message parsing in `ScreenRelay.Handle` (every read is length-checked, resize clamped to 200..4096, microphone length and rate bounded, message size capped at 1 MiB + 1, short messages capped at 256 bytes); upload paths (`ClipboardNames.SafePath` rejects absolute, drive, `..`, `.`, empty and too deep paths; files are stored as `f<index>` inside a random folder, so the browser's name never touches the server's file system); remote file names into the ZIP (checked by `FileGroupDescriptor.PathParts` before they are offered); audio and microphone formats from the server are bounded before `PcmResampler` and `AudioBridge` divide by them; `SendQueue` is bounded; picture window and RDPGFX pending queue are bounded; screen update rectangles from the server are clipped before conversion.

## Findings

1. **One acknowledgement with sequence number 2147483647 locks a CPU core forever and freezes the session for good.**
   - Where: `Integrations/Display/LinkPacer.cs:83-91` (`for (var s = first; s <= sequence; s++)`), reached from `ScreenRelay.cs:1075` (`FromBrowserAck` passes any `int`) and `ScreenStream.cs:844-847` (called under `lock (_pacerGate)`).
   - Input: the browser of a signed-in person sends the binary message `01 7F FF FF FF` (Ack, sequence `int.MaxValue`) on the picture WebSocket.
   - Result: `sequence <= _acked` is false (0), `first` is `int.MaxValue - 255`; when `s` reaches `int.MaxValue`, `s++` wraps to `int.MinValue`, which is again `<= sequence`, so the loop never ends. The receive loop spins on one core while holding `_pacerGate`. The encode loop then blocks in `AdaptToLink` (same lock), so `live.Run` never completes; `EndAsync` waits on `live.Run` forever, so the global slot (`_slots`), the person's lease and the RDP connection are never released; a later `Resume` also blocks on `_pacerGate`. Each repeat pins one more core; with 16 sessions the whole server (5 cores here) is unusable for every person until restart.
   - Fix direction: clamp `sequence` to the last sent number before the loop (as `PictureWindow.Acknowledge` does), or loop with a `long`.
   - Severity: high. Sure.

2. **The event queue of a picture session is unbounded and the remote server fills it.**
   - Where: `Integrations/Display/ScreenStream.cs:106` (`Channel.CreateUnbounded<ScreenEvent>`), fed by server-driven events at `:1006` and `:1016-1020` (every cursor shape), `:199-201` (clipboard text up to 1 MiB, images up to 32 MiB, file lists), `:552` (RDPGFX pictures, bounded only by the 45 pending frames); the only reader is `ScreenRelay.PumpToBrowserAsync` (`ScreenRelay.cs:874`), which sends at the speed of the browser's link.
   - Input: an RDP server (untrusted) that sends pointer updates in a tight loop, or announces a new clipboard picture again and again and answers each request with a 32 MiB PNG, while the browser sits on a slow link (phone). The server is on the LAN and can deliver far faster than the browser reads.
   - Result: events pile up in memory with no limit (only own-encoder pictures are held back by the window); the server process can run out of memory, which ends every person's sessions. While no browser is attached `DrainAsync` empties the queue, so the risk is with a slow browser attached.
   - Fix direction: a bounded channel, or coalescing like the dirty rectangle: keep only the latest cursor, the latest clipboard item and drop older ones.
   - Severity: medium. Likely.

3. **After an RDPGFX fallback the second TLS handshake is again "first use", so a different certificate is accepted and saved over the first one.**
   - Where: `Integrations/Display/CertificateTrust.cs:53` (`Stored` never changes after `CommitAsync`) and `:61-66`; `ScreenStream.cs:261-266` (the same `ScreenStream`, and so the same `CertificateTrust`, connects again), `:308`.
   - Input: a connection with no stored fingerprint and the setting `remote.rdp_gfx` on. The first connection presents certificate A and logs in (A is saved); the server side then makes RDPGFX unusable (no key frame within 4 s, or the channel reports unusable), so the session reconnects; this time the endpoint presents certificate B.
   - Result: `Decide(null, …, B)` is `FirstUse` again, the password is sent to B and B replaces A in the vault, without the warning a changed certificate gets. Only matters while nothing was stored yet, and the first connection was already blind trust, so the gain for an attacker is small.
   - Fix direction: after a successful commit, treat the committed fingerprint as stored for the rest of the object's life.
   - Severity: low. Likely.

4. **Resuming (or keeping) a session while RDPGFX pictures pass through forces a reconnect to the target.**
   - Where: `Integrations/Display/ScreenStream.cs:1037-1079` (`Resume` resets the window and asks for a key frame of the own encoder, but in passthrough the encode loop is idle, `:1094-1101`, and `_gfxNeedKey` stays false, `:540`); `:623-627` (watchdog: no acknowledgement for 5 s in passthrough); `:943-946` (a key frame request in passthrough means fallback).
   - Input: setting `remote.rdp_gfx` on and the server's H.264 passing through; the browser reloads or the phone drops the line, and comes back (resume token or take).
   - Result: while detached, no acknowledgements come, so after 5 s the watchdog cancels the RDP connection and reconnects without RDPGFX (a new TLS handshake and login while nobody watches). If the browser comes back within 5 s, it gets the server's next non-key frame on a fresh decoder, fails, and asks for a key frame, which also reconnects. Works in the end, but every resume costs a full reconnect, and the feature effectively switches itself off after the first reload.
   - Severity: low. Likely.

5. **Two resumes of the same waiting session at the same time: the second one hangs instead of taking over.**
   - Where: `Integrations/Display/ScreenRelay.cs:383-394` (`previous` is read before the lock is taken), `:492-495` (`Attached` is set only after the first one holds the lock).
   - Input: the same person resumes a detached session from two places (or a phone's retry) within the same moment; both read `live.Attached == null`.
   - Result: neither cancels the other; the first gets `AttachLock` and serves, the second waits on `AttachLock.WaitAsync(ct)` until the first browser leaves, its page shows "connecting" with nothing behind it. No other person is affected.
   - Severity: low. Likely.

6. **A batch of files is checked for free disk space only at its first entry.**
   - Where: `Integrations/Display/ClipboardBridge.cs:453-459` (`HasRoom` only when `index == 0`, and only for the first file's size); `:437` (the batch total may still grow to `MaxFileBytes`, 2 GiB by default, up to 64 GiB).
   - Input: free space on the clip folder's disk is a little above `size of first file + 256 MiB`; the browser sends a 1-byte first file and then large ones (up to the batch limit), in one or several sessions (each session holds one finished and one incoming batch).
   - Result: the disk fills past the 256 MiB reserve, writes stop with an `IOException` only when it is full; if the clip folder shares a disk with the database or the app's data, those fail too until the batch is replaced or the session ends.
   - Severity: low. Sure.

7. **The error text for a too large clipboard picture names the wrong limit.**
   - Where: `Integrations/Display/ClipboardBridge.cs:366` says "höchstens 14 MB", the limit is `MaxImageBytes` = 32 MiB (`:85`).
   - Input: the browser sends a picture of, say, 40 MB.
   - Result: the person is told 14 MB, and a 20 MB picture would in fact be accepted. Also the text is fixed German in C# instead of a `Texts` key (I18N-01, I18N-02); the other messages of the bridge share this.
   - Severity: low. Sure.

8. **Comments point at documents that do not exist, and the protocol description misses a quality level.**
   - Where: `Integrations/Display/ScreenStream.cs:87` (`docs/RDPGFX.md`), `:299` (`docs/DRIVES.md`), `ScreenRelay.cs:201` (`docs/SESSION-KEEP.md`); none of them is in `docs/`. `ScreenProtocol.cs:59` lists levels 0 to 3 for message 31, while `StreamQuality.Fastest = 4` exists and is accepted (`StreamQuality.cs:27`, `StreamQualityPolicy.Parse`).
   - Result: a reader cannot find the decisions behind RDPGFX, kept sessions and the drive; the protocol table is wrong for level 4 (C-11, docs change with behaviour).
   - Severity: low. Sure.
