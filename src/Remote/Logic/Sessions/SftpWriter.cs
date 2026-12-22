using System.Security.Cryptography;
using System.Text;
using Remote.Integrations.Ssh;

namespace Remote.Sessions;

/// <summary>A write that stopped: the stable code and the name it is about (a name the person sees, never written to a log).</summary>
public sealed class CopyFailed(string code, string? name = null, Exception? inner = null) : Exception(code, inner)
{
    public string Code { get; } = code;
    public string? Name { get; } = name;
}

/// <summary>The names a copy writes. A name from a source computer is foreign data: it is one segment, never ".", "..", a path or a control character.</summary>
public static class CopyNames
{
    private const int MaxBytes = 255, PartStem = 200;
    public const string PartMark = ".remote-part-", OldMark = ".remote-old-";

    public static bool Valid(string? name) => SshUploadRules.ValidName(name) && Encoding.UTF8.GetByteCount(name!) <= MaxBytes;

    public static string Join(string folder, string name) => folder.TrimEnd('/') + "/" + name;

    /// <summary>The temporary name a file is written under, so a person who finds one knows what it was.</summary>
    public static string Part(string name) => "." + Cut(name, PartStem) + PartMark + Random();

    public static string Old(string name) => "." + Cut(name, PartStem) + OldMark + Random();

    /// <summary>"name (2).ext"; a folder and a name that only starts with a dot keep no extension apart.</summary>
    public static string Numbered(string name, int n, bool folder)
    {
        var dot = folder ? -1 : name.LastIndexOf('.');
        var (stem, ext) = dot > 0 ? (name[..dot], name[dot..]) : (name, "");
        var tail = $" ({n}){ext}";
        if (Encoding.UTF8.GetByteCount(tail) >= MaxBytes) (stem, tail) = (name, $" ({n})");
        return Cut(stem, MaxBytes - Encoding.UTF8.GetByteCount(tail)) + tail;
    }

    private static string Random() => Convert.ToHexStringLower(RandomNumberGenerator.GetBytes(8));

    private static string Cut(string text, int bytes)
    {
        var used = 0;
        var at = 0;
        foreach (var rune in text.EnumerateRunes())
        {
            if ((used += rune.Utf8SequenceLength) > bytes) break;
            at += rune.Utf16SequenceLength;
        }
        return text[..at];
    }
}

/// <summary>
/// Writes into folders of one computer so that nothing half ever stands under a real name: a file goes under a temporary name beside its place and is renamed when it is complete and its length is right; on a failure or a cancel the
/// part is deleted (on a new login when the old one is broken), and <see cref="PartLeft"/> says so when that did not work either. An existing file is only replaced by a part that is whole.
/// </summary>
public sealed class SftpWriter(ISftpSource target, Func<CancellationToken, Task<ISftpSource?>> reopen)
{
    private const int LastNumber = 100;

    public string? PartLeft { get; private set; }

    public async Task<Dictionary<string, SftpEntry>> EntriesAsync(string folder, CancellationToken ct)
    {
        var list = await Guard(() => target.List(folder, int.MaxValue), ct);
        var byName = new Dictionary<string, SftpEntry>(StringComparer.Ordinal);
        foreach (var e in list) byName[e.Name] = e;
        return byName;
    }

    public Task MakeDirectoryAsync(string path, CancellationToken ct) => Guard(() => { target.MakeDirectory(path); return true; }, ct);

    /// <summary>A free name for <paramref name="name"/> under <paramref name="conflict"/>: itself when nothing is there, a numbered one for keepBoth; else it is refused.</summary>
    public static string FreeName(string name, string conflict, IReadOnlyDictionary<string, SftpEntry> existing, bool folder)
    {
        if (!existing.ContainsKey(name)) return name;
        if (conflict == CopyConflicts.KeepBoth)
            for (var n = 2; n <= LastNumber; n++)
                if (CopyNames.Numbered(name, n, folder) is var next && !existing.ContainsKey(next)) return next;
        throw new CopyFailed(CopyCodes.Exists, name);
    }

    /// <summary>Writes one file into <paramref name="folder"/>; <paramref name="data"/> gives exactly <paramref name="length"/> bytes or nothing is renamed. Returns the name it got.</summary>
    public async Task<string> PlaceAsync(string folder, string name, Stream data, long length, string conflict, Action<int> moved, CancellationToken ct)
    {
        var part = CopyNames.Join(folder, CopyNames.Part(name));
        using var read = new CopyReader(data, name, length, moved, ct);
        try
        {
            // not given the token: the write must have ended before the part is removed (the reader stops it)
            try { await Task.Run(() => target.WriteNew(part, read), CancellationToken.None); }
            catch (Exception e) when (e is not (OperationCanceledException or CopyFailed)) { ct.ThrowIfCancellationRequested(); throw new CopyFailed(CopyCodes.WriteFailed, name, e); }
            ct.ThrowIfCancellationRequested();
            var written = await Guard(() => target.Stat(part), ct);
            if (read.Count != length || written?.Size != length) throw new CopyFailed(CopyCodes.Length, name);
            return await SettleAsync(folder, name, part, conflict, ct);
        }
        catch
        {
            await RemovePartAsync(part);
            throw;
        }
    }

    // from the whole part to its name; the folder is listed now, not when the write began
    private async Task<string> SettleAsync(string folder, string name, string part, string conflict, CancellationToken ct)
    {
        for (var attempt = 0; ; attempt++)
        {
            var existing = await EntriesAsync(folder, ct);
            if (conflict == CopyConflicts.Replace && existing.TryGetValue(name, out var old))
            {
                if (old.IsDirectory) throw new CopyFailed(CopyCodes.ExistsKind, name);
                await Guard(() => { Swap(folder, name, part); return true; }, ct);
                return name;
            }
            var free = FreeName(name, conflict, existing, folder: false);
            try { await Guard(() => { target.Rename(part, CopyNames.Join(folder, free)); return true; }, ct); return free; }
            catch (CopyFailed) when (attempt < 3) { /* somebody may have taken the name meanwhile: look again */ }
        }
    }

    private void Swap(string folder, string name, string part)
    {
        var final = CopyNames.Join(folder, name);
        if (target.TryReplace(part, final)) return;
        // no atomic swap on this computer: the old file steps aside and comes back if the new one cannot take its place
        var aside = CopyNames.Join(folder, CopyNames.Old(name));
        target.Rename(final, aside);
        try { target.Rename(part, final); }
        catch
        {
            try { target.Rename(aside, final); }
            catch (Exception) { PartLeft = SftpPaths.NameOf(aside); }      // the old file lives on under this name
            throw;
        }
        try { target.DeleteFile(aside); }
        catch (Exception) { PartLeft = SftpPaths.NameOf(aside); }
    }

    private async Task RemovePartAsync(string part)
    {
        static void Remove(ISftpSource on, string path) { if (on.Stat(path) is not null) on.DeleteFile(path); }
        try { await Task.Run(() => Remove(target, part)); return; }
        catch (Exception) { /* the login is broken: once more on a new one */ }
        try
        {
            using var again = await reopen(CancellationToken.None);
            if (again is not null) { await Task.Run(() => Remove(again, part)); return; }
        }
        catch (Exception) { /* said below */ }
        PartLeft = SftpPaths.NameOf(part);
    }

    private static async Task<T> Guard<T>(Func<T> call, CancellationToken ct)
    {
        ct.ThrowIfCancellationRequested();
        try { return await Task.Run(call, ct); }
        catch (Exception e) when (e is not (OperationCanceledException or CopyFailed)) { throw new CopyFailed(CopyCodes.WriteFailed, null, e); }
    }
}

/// <summary>
/// What the SFTP write reads (on a thread of its own): counts, stops at a cancel and at a byte too many, and tells a fault of the source apart from one of the target. The source may be a body of a request, which only reads with await.
/// </summary>
internal sealed class CopyReader(Stream inner, string name, long length, Action<int> moved, CancellationToken ct) : Stream
{
    public long Count { get; private set; }

    public override int Read(byte[] buffer, int offset, int count)
    {
        ct.ThrowIfCancellationRequested();
        int n;
        try { n = inner.ReadAsync(buffer.AsMemory(offset, count), ct).AsTask().GetAwaiter().GetResult(); }
        catch (Exception e) when (e is not OperationCanceledException) { ct.ThrowIfCancellationRequested(); throw new CopyFailed(CopyCodes.ReadFailed, name, e); }
        Count += n;
        if (Count > length) throw new CopyFailed(CopyCodes.Length, name);
        if (n > 0) moved(n);
        return n;
    }

    public override bool CanRead => true;
    public override bool CanSeek => false;
    public override bool CanWrite => false;
    public override long Length => throw new NotSupportedException();
    public override long Position { get => throw new NotSupportedException(); set => throw new NotSupportedException(); }
    public override void Flush() { }
    public override long Seek(long offset, SeekOrigin origin) => throw new NotSupportedException();
    public override void SetLength(long value) => throw new NotSupportedException();
    public override void Write(byte[] buffer, int offset, int count) => throw new NotSupportedException();
}
