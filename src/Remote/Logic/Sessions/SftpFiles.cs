using System.IO.Compression;
using Base.Core;
using Remote.Connections;
using Remote.Integrations.JulOs;
using Remote.Integrations.Ssh;

namespace Remote.Sessions;

/// <summary>What the file panel got for one person's connection: a login on the target and what to say about it. Disposed when the request ends; nothing of it stays.</summary>
public sealed class SftpLogin(ISftpSource source, Guid connectionId, string connectionName) : IDisposable
{
    public ISftpSource Source { get; } = source;
    public Guid ConnectionId { get; } = connectionId;
    public string ConnectionName { get; } = connectionName;
    public void Dispose() => Source.Dispose();
}

/// <summary>A listed folder: its absolute path as the target shows it, and its entries (folders first, then by name).</summary>
public sealed record SftpListing(string Path, string? Parent, IReadOnlyList<SftpEntry> Entries);

/// <summary>What a folder ZIP left out: entries that could not be read or named, and links, which are not followed.</summary>
public sealed record ZipOutcome(int LeftOut, int Links);

/// <summary>The two headings of the list inside a ZIP that left something out, in the language of the person.</summary>
public sealed record ZipWords(string LeftOut, string Links)
{
    public static readonly ZipWords English = new("Not included (could not be read):", "Links (not followed):");
}

/// <summary>
/// The file panel of an SSH connection (browse and download, nothing is written on the target or kept here). A person gets only their own connection (the vault read is the person's own, a foreign id is "not found"), through the same host-key check as the shell
/// (<see cref="SftpHostKey"/>: only the stored key), and a path is relative to what SFTP shows. A download is a file as itself (with Range) or a folder as a ZIP streamed while it is read.
/// </summary>
public sealed class SftpFiles(IJulOsLink link, ConnectionBook book, ISftpConnector connector, SessionSettings? settings = null)
{
    public const string NotFound = "files.not_found", BadPath = "files.bad_path", HostKey = "files.host_key", Unreachable = "files.unreachable", LogonFailed = "files.logon_failed", NotSsh = "files.not_ssh", TooMany = "sftp.too_many", OwnNetwork = "files.own_network", NotAllowed = "files.not_allowed";

    private static readonly System.Collections.Concurrent.ConcurrentDictionary<Guid, SemaphoreSlim> Gates = new();
    public const int PerPerson = 2, MaxListed = 5000;

    /// <summary>One of the few places a person has for panel requests at the same time (a download holds one while it runs); null when they are all taken.</summary>
    public static IDisposable? TryEnter(Guid userId)
    {
        var gate = Gates.GetOrAdd(userId, _ => new SemaphoreSlim(PerPerson));
        return gate.Wait(0) ? new Release(gate) : null;
    }
    private sealed class Release(SemaphoreSlim gate) : IDisposable { private int _done; public void Dispose() { if (Interlocked.Exchange(ref _done, 1) == 0) gate.Release(); } }

    public async ValueTask<Result<SftpLogin>> OpenAsync(Guid userId, Guid connectionId, CancellationToken ct)
    {
        var access = await link.OpenAsync(userId, ct);
        if (!access.Ok) return access.Error!;
        var stored = await book.OpenAsync(access.Value, connectionId, ct);       // the person's own vault: another person's id is not found
        if (!stored.Ok) return Error.NotFound(NotFound, "This connection does not exist.");
        var c = stored.Value.Connection;
        if (c.Kind != ConnectionKinds.Ssh) return Error.Invalid(NotSsh, "Files are only for an SSH connection.");
        var host = await book.AddressOfAsync(access.Value, c, ct);
        if (!host.Ok) return host.Error!;
        var secret = stored.Value.Secret;
        if (string.IsNullOrEmpty(secret.Password) && string.IsNullOrEmpty(secret.PrivateKey)) return Error.Invalid("session.password_needed", "A stored login is needed for the files.");
        var options = new SshConnectOptions(host.Value, c.Port, c.User, secret.Password ?? "", 80, 24) { PrivateKey = secret.PrivateKey ?? "", Passphrase = secret.Passphrase ?? "" };
        if (settings is not null) options = options with { Network = (await settings.ForAsync(host.Value, c is { Address.Length: 0, HostId: not null }, ct)).Network };       // the rules the shell gets, with the administrator's exceptions
        try
        {
            var source = await connector.ConnectAsync(options, c.HostKey, ct);
            return new SftpLogin(source, c.Id, c.Name);
        }
        catch (SshException e)
        {
            return e.Failure switch
            {
                SshFailure.HostKeyRejected => Error.Forbidden(HostKey, "The identity key of the computer is not the one that is saved. Open the terminal first."),
                SshFailure.OwnNetwork => Error.Forbidden(OwnNetwork, "This address belongs to the server itself or to its own networks."),
                SshFailure.NotAllowed => Error.Forbidden(NotAllowed, "This address is not allowed."),
                SshFailure.LogonFailed => Error.Forbidden(LogonFailed, "The sign-in was refused."),
                _ => new Error(ErrorKind.BadGateway, Unreachable, "The computer cannot be reached."),
            };
        }
    }

    public async Task<Result<SftpListing>> ListAsync(SftpLogin login, string? path, CancellationToken ct)
    {
        var abs = SftpPaths.Resolve(path, login.Source.Home);
        if (abs is null) return Error.Invalid(BadPath, "This path is not allowed.");
        try
        {
            var entries = await Task.Run(() => login.Source.List(abs, MaxListed + 1), ct);
            var sorted = entries.OrderByDescending(e => e.IsDirectory).ThenBy(e => e.Name, StringComparer.OrdinalIgnoreCase).Take(MaxListed).ToArray();
            var parent = abs == "/" ? null : abs[..Math.Max(1, abs.TrimEnd('/').LastIndexOf('/'))];
            return new SftpListing(abs, parent, sorted);
        }
        catch (Exception e) when (e is not OperationCanceledException) { return Error.NotFound(NotFound, "The folder cannot be read."); }
    }

    /// <summary>Where a file or folder is and what it is (null: it does not exist, or the path is not allowed).</summary>
    public async Task<(string Path, SftpEntry Entry)?> StatAsync(SftpLogin login, string? path, CancellationToken ct)
    {
        var abs = SftpPaths.Resolve(path, login.Source.Home);
        if (abs is null) return null;
        try
        {
            var entry = await Task.Run(() => login.Source.Stat(abs), ct);
            return entry is null ? null : (abs, entry with { Name = SftpPaths.NameOf(abs) ?? "files" });
        }
        catch (Exception e) when (e is not OperationCanceledException) { return null; }
    }

    /// <summary>Writes the bytes of one range of a file to <paramref name="to"/>, counting what went out in <paramref name="counter"/> (a download that is cut still has its count).</summary>
    public async Task CopyRangeAsync(SftpLogin login, string path, long start, long count, Stream to, TransferCount counter, CancellationToken ct)
    {
        using var file = await Task.Run(() => login.Source.OpenRead(path), ct);
        if (start > 0) file.Seek(start, SeekOrigin.Begin);
        var buffer = new byte[64 * 1024];
        long sent = 0;
        counter.AddFile();
        while (sent < count)
        {
            var want = (int)Math.Min(buffer.Length, count - sent);
            var n = await Task.Run(() => file.Read(buffer, 0, want), ct);
            if (n <= 0) break;
            await to.WriteAsync(buffer.AsMemory(0, n), ct);
            sent += n;
            counter.AddBytes(n);
        }
    }

    /// <summary>The longest a ZIP may run (a wall clock), so a huge folder cannot hold a login for ever.</summary>
    public static readonly TimeSpan ZipMaxTime = TimeSpan.FromMinutes(30);

    /// <summary>The list of what a ZIP left out, at the root of the archive, beside the folder.</summary>
    public const string ZipList = "NOT-INCLUDED.txt";

    /// <summary>
    /// A folder as a ZIP, written to <paramref name="to"/> while it is read (nothing is stored here). The archive writer is synchronous and the web server refuses synchronous writes, so it writes into a small buffer
    /// (<see cref="PushSink"/>) that is pushed with an awaited write after every piece. Names inside are the folder's name and the way down (<see cref="SftpPaths.ZipName"/>).
    /// <b>Nothing is left out in silence:</b> the tree is looked through first, counted as a copy counts it (<see cref="SftpTree"/>), and beyond a limit nothing is written (<see cref="CopyFailed"/>); links and what cannot
    /// be read or named are listed in <see cref="ZipList"/> inside the archive and counted in the outcome. A file that ends early or runs out of <see cref="ZipMaxTime"/> ends the call with an error and no closed archive.
    /// What was written is counted in <paramref name="counter"/>.
    /// </summary>
    public async Task<ZipOutcome> WriteZipAsync(SftpLogin login, string folder, string folderName, Stream to, TransferCount counter, CancellationToken ct, ZipWords? words = null)
    {
        using var cap = CancellationTokenSource.CreateLinkedTokenSource(ct);
        cap.CancelAfter(ZipMaxTime);
        ct = cap.Token;
        var tree = await SftpTree.ScanAsync(login.Source, folder, folderName, long.MaxValue, ct);
        var root = SftpPaths.ZipName([folderName]) ?? "files";
        var leftOut = tree.LeftOut.Select(p => root + "/" + p).ToList();
        var push = new PushSink(to);
        var zip = new ZipArchive(push, ZipArchiveMode.Create, leaveOpen: true);
        var buffer = new byte[64 * 1024];
        // a folder with nothing to show in the archive gets an entry of its own, so it is there; one that could not be read is only in the list
        var filled = tree.Items.Where(i => i.Parts.Length > 1).Select(i => string.Join('/', i.Parts[..^1])).ToHashSet(StringComparer.Ordinal);
        var unread = tree.LeftOut.ToHashSet(StringComparer.Ordinal);
        if (tree.Items.Count == 0 && tree.LeftOut.Count == 0 && tree.Links.Count == 0) zip.CreateEntry(root + "/");
        foreach (var item in tree.Items)
        {
            ct.ThrowIfCancellationRequested();
            var way = string.Join('/', item.Parts);
            if (SftpPaths.ZipName([root, .. item.Parts]) is not { } name) { leftOut.Add(root + "/" + way); continue; }
            if (item.Entry.IsDirectory)
            {
                if (!filled.Contains(way) && !unread.Contains(way)) zip.CreateEntry(name + "/");
                continue;
            }
            Stream source;
            try { source = await Task.Run(() => login.Source.OpenRead(item.Path), ct); }       // a file that cannot be opened (no permission, gone) is listed, the archive goes on
            catch (Exception e) when (e is not OperationCanceledException) { leftOut.Add(name); continue; }
            using (source)
            {
                var entry = zip.CreateEntry(name, CompressionLevel.Fastest);
                counter.AddFile();
                long read = 0;
                await using (var sink = entry.Open())
                {
                    int n;
                    while ((n = await Task.Run(() => source.Read(buffer, 0, buffer.Length), ct)) > 0)
                    {
                        await sink.WriteAsync(buffer.AsMemory(0, n), ct);
                        read += n;
                        counter.AddBytes(n);
                        await push.PushAsync(ct);
                    }
                }
                if (read < item.Entry.Size) throw new IOException("A file ended before its length.");          // as a copy does: a part is never passed off as the whole
                await push.PushAsync(ct);
            }
        }
        var links = tree.Links.Select(p => root + "/" + p).ToList();
        if (leftOut.Count > 0 || links.Count > 0) await WriteListAsync(zip, root == ZipList ? "NOT-INCLUDED-2.txt" : ZipList, words ?? ZipWords.English, leftOut, links, ct);
        zip.Dispose();            // the central directory
        await push.PushAsync(ct);
        return new ZipOutcome(leftOut.Count, links.Count);
    }

    private static async Task WriteListAsync(ZipArchive zip, string name, ZipWords words, List<string> leftOut, List<string> links, CancellationToken ct)
    {
        var text = new System.Text.StringBuilder();
        foreach (var (heading, paths) in new[] { (words.LeftOut, leftOut), (words.Links, links) })
        {
            if (paths.Count == 0) continue;
            text.Append(heading).Append("\r\n");
            // a name is foreign data: a line break in it must not look like another line
            foreach (var path in paths) text.Append(string.Concat(path.Select(c => char.IsControl(c) ? '?' : c))).Append("\r\n");
            text.Append("\r\n");
        }
        await using var list = zip.CreateEntry(name, CompressionLevel.Fastest).Open();
        await list.WriteAsync(System.Text.Encoding.UTF8.GetBytes(text.ToString()), ct);
    }
}

/// <summary>What a transfer has moved so far, read by whoever writes the audit line even when the transfer was cut.</summary>
public sealed class TransferCount
{
    private int _files;
    private long _bytes;
    public int Files => Volatile.Read(ref _files);
    public long Bytes => Interlocked.Read(ref _bytes);
    public void AddFile() => Interlocked.Increment(ref _files);
    public void AddBytes(long n) => Interlocked.Add(ref _bytes, n);
}

/// <summary>
/// A write-only stream that only collects what a synchronous writer (the ZIP archive) writes; <see cref="PushAsync"/> sends the collected bytes to the real stream with an awaited write. It does not seek, so the archive uses data descriptors
/// and needs no second pass. It never makes a synchronous call on the target.
/// </summary>
public sealed class PushSink(Stream target) : Stream
{
    private readonly MemoryStream _held = new();
    public async Task PushAsync(CancellationToken ct)
    {
        if (_held.Length == 0) return;
        var bytes = _held.GetBuffer().AsMemory(0, (int)_held.Length);
        await target.WriteAsync(bytes, ct);
        _held.SetLength(0);
    }
    public override void Write(byte[] buffer, int offset, int count) => _held.Write(buffer, offset, count);
    public override void Write(ReadOnlySpan<byte> buffer) => _held.Write(buffer);
    public override void Flush() { }
    public override bool CanRead => false;
    public override bool CanSeek => false;
    public override bool CanWrite => true;
    public override long Length => throw new NotSupportedException();
    public override long Position { get => throw new NotSupportedException(); set => throw new NotSupportedException(); }
    public override int Read(byte[] buffer, int offset, int count) => throw new NotSupportedException();
    public override long Seek(long offset, SeekOrigin origin) => throw new NotSupportedException();
    public override void SetLength(long value) => throw new NotSupportedException();
}
