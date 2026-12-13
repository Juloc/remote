# Review: rdp-channels (13 Dec 2026, dev at df7c8b7)

Area: the RDP virtual channels and the shared drive. Read-only review; nothing was built or run.

Files read (under `src/Remote/Integrations/Display/Rdp/`):

- `Channels/AudioInputChannel.cs`, `Channels/ChannelChunks.cs`, `Channels/ChannelReassembler.cs`, `Channels/ChannelSupport.cs`,
  `Channels/ClipboardChannel.cs`, `Channels/ClipboardText.cs`, `Channels/ClipFormat.cs`, `Channels/DeviceIndependentBitmap.cs`,
  `Channels/DisplayControlChannel.cs` (the receive and fit parts), `Channels/DynamicChannel.cs`, `Channels/DynamicChannels.cs`,
  `Channels/FileGroupDescriptor.cs`, `Channels/GfxChannel.cs`, `Channels/GfxPdu.cs`, `Channels/RdpdrChannel.cs`,
  `Channels/SoundChannel.cs`, `Channels/StaticChannel.cs`
- `Drive/DriveJail.cs`, `Drive/DriveRoot.cs`, `Drive/DriveService.cs`, `Drive/JailFs.cs`
- For context only: where the reassembler is made (`RdpClient.cs:73`), where the drive switches come from (`Logic/Sessions/SessionPlanner.cs:71`,
  `Data/Connections/ConnectionInput.cs:58`, `Data/Sessions/SessionSettingRules.cs:22`), and the use of `FileGroupDescriptor.PathParts`
  (`Integrations/Display/ClipboardBridge.cs:871`).

The path checks themselves hold: I found no way for the server to get outside the drive folder. Paths must start with a separator,
every name is accepted or rejected, never cleaned up, so there is no `.`, `..`, hidden name, separator, lookalike or control
character. A symlink in an existing part is refused. Files are opened with `openat2(RESOLVE_BENEATH|NO_SYMLINKS)` and then checked
through `/proc/self/fd`, and a file is only shortened after that check. Folder listings go through the opened descriptor. The
static and dynamic reassembly, sound, microphone, display control, GFX framing and the clipboard parsing check every length and
count against the bytes they actually got. The findings are below.

## Findings

1. **A read-only drive lets the server create files and folders (CreateDisposition outside 0 to 5)**
   - Where: `Drive/DriveService.cs:283-284` (how `creates` and `wantsWrite` are worked out), then `:337-340` (`Directory.CreateDirectory`) and `:354` (`_fs.Open(segments, write, !exists, ...)`).
   - Input: an `IRP_MJ_CREATE` for a path that does not exist, with `DesiredAccess = FILE_READ_DATA` (no write bits), `CreateDisposition = 6` (or any value above 5), no `FILE_DELETE_ON_CLOSE`. Two cases:
     - `CreateOptions` without `FILE_DIRECTORY_FILE`: `creates` is false, because only `CreateNew` and `OpenIf` count. So `wantsWrite` is false and the read-only check at `:287` passes. The "not exists" branch rejects only `Open` and `Overwrite`. Then `_fs.Open(..., create: !exists)` runs `O_CREAT|O_EXCL|O_RDWR`, and an empty file is created.
     - The same request with `FILE_DIRECTORY_FILE`: `Directory.CreateDirectory(full)` creates the folder.
   - Impact: the promise "read only unless the switch is on" is broken. Any hostile server can create files and folders with names it picks, as many as it likes and down to 32 levels deep, in the folder that every session shares (see 3). That uses up inodes and disk, and it puts entries there that the people and other sessions will see. It also makes a hostile listing cheap to set up (20,000 entries with long names, see 2).
   - Fix direction: reject any disposition above `OverwriteIf` with `STATUS_INVALID_PARAMETER`. Or count "not exists and not `Open`/`Overwrite`" as `creates`, which puts it under `wantsWrite`.
   - Severity: medium. Sure.

2. **Drive requests can pile up to about 16 GB in memory (256 queued copies of up to 64 MB each)**
   - Where: `Drive/DriveService.cs:21` and `:60` (the queue is limited by count only, `MaxQueued = 256`), `:121` (`message.ToArray()` for every request), and `RdpClient.cs:73` (the `rdpdr` reassembler keeps the 64 MB default, `ChannelReassembler.cs:11`).
   - Input: the server first queues small requests that keep the single drive worker busy. Examples: initial `QueryDirectory` calls on a large folder with a costly pattern (a large folder can be made with finding 1 even on a read-only drive), or any request on a slow disk or network mount. Then it sends the rest up to 256 queued messages as requests padded to 64 MB. `Header()` reads only the first 24 bytes, so a `Close` or `Flush` with 64 MB of trailing bytes is accepted and copied in full.
   - Impact: memory grows only as fast as the server sends data, but there is no byte limit. Each padded request holds 64 MB until the worker gets to it. Several GB are within reach of one session on a 12 GB machine, and that takes the whole app down for everybody.
   - Fix direction: give `rdpdr` its own small reassembler limit. The largest real request is a write: the write size plus 56 bytes, and clients cap it at about 64 KB to 1 MB. Or limit the queue by bytes as well as by count.
   - Severity: medium. Likely (the mechanism is sure; how much piles up depends on the network and the disk).

3. **One drive folder for all people: one person's server can read, overwrite and delete what other people's sessions put there**
   - Where: `Drive/DriveRoot.cs:40` (`For(writable)` hands every connection the same root), with `remote.drive_root` set per instance (`SessionSettingRules.cs:22`). The two switches belong to each connection (`ConnectionInput.cs:58-59`), so any person with `remote.use` can turn them on.
   - Sequence: person A shares the drive with write access. A file A copies there from A's remote desktop is in the same folder that person B's connection sees. B's server is not trusted and can read it, change it (`Write`, `Rename` with replace) or delete it (`FileDisposition`, `DeleteOnClose`).
   - Impact: files cross from one person to another. That goes against "another person must never reach this person's sessions/files" as far as files are concerned. I found no decision in `docs/DECISIONS.md` that makes this deliberate (searched for drive, folder and `REMOTE_DRIVE_ROOT`).
   - Fix direction: a subfolder for each person (the `sub`) under the root, created on first use. Or write down in `docs/DECISIONS.md` that the folder is shared on purpose and tell the person so on the switch.
   - Severity: medium. Sure about the mechanism; unsure whether a shared folder is intended.

4. **A GFX message of a few bytes makes the client allocate and zero 16 MB**
   - Where: `Channels/GfxPdu.cs:111-117`. `new byte[total]` comes before any segment is read; `total` is only checked against `MaxPayload` (16 MB).
   - Input: an `RDP_SEGMENTED_DATA` with descriptor `0xE1`, `segmentCount = 0` and `uncompressedSize = 16 MB`, which is about 8 bytes on the wire. The 16 MB array is allocated and zeroed, then `filled != total` rejects the message. In this message alone the gain is about two million to one.
   - Impact: the first such message sets `_unusable` (`GfxChannel.cs:137-140`) and later messages are ignored, so it happens once per pipeline opening. That limits the effect. What remains is one wasted large-object allocation each time the server reopens the channel. Low.
   - Fix direction: before allocating, check that `total` is no more than the bytes left in the message (minus one byte per segment).
   - Severity: low. Sure.

Nothing else found that I could tie to a line and an input. Checked and found clean:

- the chunk and dynamic-channel reassembly (lengths, skipping, growth only with real bytes)
- the `rdpdr` handshake and capability loop
- sound and microphone format lists (counts bounded by bytes, 16-bit sizes)
- display control (the area in `UInt128`)
- the clipboard: format lists up to 1 MB, file contents responses held to the size asked for, request, lock and stream limits
- `FileGroupDescriptor.Decode`: the count is checked against the length
- DIB to BMP: the offsets are checked
- the drive's read and write bounds (`MaxReadBytes`, `MaxFileBytes`, no overflow in `offset + length`)
- rename into existing folders
- deleting the root

## Verification

1. confirmed (medium) — `Drive/DriveService.cs:283-284` count only `CreateNew` and `OpenIf` as creating, so disposition 6+ with read-only access leaves `wantsWrite` false and passes `:287`; the missing-file branch `:315-326` rejects only `Open`/`Overwrite`; then `:337` (`Directory.CreateDirectory`) or `:354` with `create: !exists`, which `Drive/JailFs.cs:82` turns into `O_RDWR|O_CREAT|O_EXCL`. Nothing earlier checks the disposition. Fix: in `Create` reject any disposition above `OverwriteIf` with `STATUS_INVALID_PARAMETER` right after reading it, and work out `creates` as "the object does not exist and the disposition is not `Open`/`Overwrite`" so every creating path falls under `wantsWrite`; add tests for disposition 6 (file and folder) on a read-only drive in `tests/Remote.Tests/Engine/Drive/DriveServiceTests.cs`.
2. confirmed (low, was medium) — `RdpClient.cs:73` gives `rdpdr` the default 64 MB reassembler (`Channels/ChannelReassembler.cs:11`), `Drive/DriveService.cs:121` copies every message and `:60` bounds the queue by count only, and `Header` (`:166-173`) accepts trailing bytes. Lowered: replies go out through the non-blocking send queue (`RdpClient.cs:198`), so the server cannot stall the worker by not reading; a pile-up needs the worker to be slow on the disk while the server pushes GBs at more than a gigabit per second. Fix: make the reassembler limit per channel and give `rdpdr` a small one (largest real request: `MaxReadBytes`-sized write plus its header, so about 1 MB plus 64 bytes) where `JoinedChannel` is built in `RdpClient.cs`, using the existing `ChannelReassembler(int)` constructor; optionally also bound `DriveService`'s queue by bytes.
3. owner (medium) — the mechanism holds: `Drive/DriveRoot.cs:40` hands every connection the same root, the setting is per instance (`Data/Sessions/SessionSettingRules.cs:22`, `:34`), and connections are per person in the JulOS vault (DECISIONS 4), so two people's servers see one folder. No decision in `docs/DECISIONS.md` and the hints (`Texts/en.txt:64`, `:99-100`) do not say the folder is shared. Whether one shared folder is intended or each person gets a subfolder (by `sub`) is the owner's call.
4. confirmed (low) — `Channels/GfxPdu.cs:111-117` allocates `new byte[total]` (up to `MaxPayload`) before reading any segment; with `count = 0` the 8-byte message reaches `:140` and is rejected only after the allocation. `GfxChannel.cs:137-140` gives the pipeline up after the first one, which keeps it to one allocation per opening. Fix: in `TryUnwrap` reject `total` greater than `reader.Remaining` minus 5 bytes per segment (or simply `count == 0` and `total > reader.Remaining`) before allocating; add a test in the GFX tests.
