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

    /// <summary>
    /// A folder as a ZIP, written to <paramref name="to"/> while it is read (nothing is stored here). The archive writer is synchronous and the web server refuses synchronous writes, so it writes into a small buffer
    /// (<see cref="PushSink"/>) that is pushed with an awaited write after every piece. Names inside are the folder's name and the way down (<see cref="SftpPaths.ZipName"/>), links and files that cannot be read are left out, and
    /// folders count toward <see cref="SftpPaths.MaxZipEntries"/> like files do; at most <see cref="SftpPaths.MaxDepth"/> levels and <see cref="ZipMaxTime"/>. What was written is counted in <paramref name="counter"/>.
    /// </summary>
    public async Task WriteZipAsync(SftpLogin login, string folder, string folderName, Stream to, TransferCount counter, CancellationToken ct)
    {
        using var cap = CancellationTokenSource.CreateLinkedTokenSource(ct);
        cap.CancelAfter(ZipMaxTime);
        ct = cap.Token;
        int entries = 0;
        var push = new PushSink(to);
        var zip = new ZipArchive(push, ZipArchiveMode.Create, leaveOpen: true);
        var buffer = new byte[64 * 1024];
        var work = new Stack<(string Dir, List<string> Parts)>();
        work.Push((folder, [folderName]));
        while (work.Count > 0 && entries < SftpPaths.MaxZipEntries)
        {
            var (dir, parts) = work.Pop();
            IReadOnlyList<SftpEntry> list;
            try { list = await Task.Run(() => login.Source.List(dir, SftpPaths.MaxZipEntries), ct); }
            catch (Exception e) when (e is not OperationCanceledException) { continue; }
            if (list.Count == 0 && SftpPaths.ZipName(parts) is { } emptyName) { zip.CreateEntry(emptyName + "/"); entries++; }
            foreach (var e in list.OrderBy(x => x.Name, StringComparer.Ordinal))
            {
                if (entries >= SftpPaths.MaxZipEntries) break;
                if (e.IsLink) continue;
                var childParts = new List<string>(parts) { e.Name };
                var childPath = dir.TrimEnd('/') + "/" + e.Name;
                if (e.IsDirectory) { entries++; if (childParts.Count <= SftpPaths.MaxDepth) work.Push((childPath, childParts)); continue; }
                if (SftpPaths.ZipName(childParts) is not { } name) continue;
                Stream source;
                try { source = await Task.Run(() => login.Source.OpenRead(childPath), ct); }       // a file that cannot be opened (no permission, gone) is left out, the archive goes on
                catch (Exception ex) when (ex is not OperationCanceledException) { continue; }
                using (source)
                {
                    var entry = zip.CreateEntry(name, CompressionLevel.Fastest);
                    entries++;
                    counter.AddFile();
                    await using (var sink = entry.Open())
                    {
                        int n;
                        while ((n = await Task.Run(() => source.Read(buffer, 0, buffer.Length), ct)) > 0)
                        {
                            await sink.WriteAsync(buffer.AsMemory(0, n), ct);
                            counter.AddBytes(n);
                            await push.PushAsync(ct);
                        }
                    }
                    await push.PushAsync(ct);
                }
            }
        }
        zip.Dispose();            // the central directory
        await push.PushAsync(ct);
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
