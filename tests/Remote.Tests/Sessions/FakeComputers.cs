using System.Collections.Concurrent;
using Remote.Integrations.Ssh;

namespace Remote.Tests.Sessions;

/// <summary>A computer's files in memory, by address. A link points at another path and is followed by a look at a path, as on a real computer; a list of a folder shows it as a link.</summary>
internal sealed class FakeDisk
{
    public sealed record Node(bool Folder, byte[] Data, string? Link = null);

    public readonly Lock Gate = new();
    public Dictionary<string, Node> Nodes { get; } = new(StringComparer.Ordinal) { ["/"] = new(true, []), ["/home"] = new(true, []), ["/home/t"] = new(true, []) };

    public bool Posix { get; set; } = true;
    /// <summary>A write breaks after so many bytes and takes the login with it.</summary>
    public int? CutWriteAfter { get; set; }
    /// <summary>A read of this file ends early after so many bytes.</summary>
    public (string Path, int After)? CutRead { get; set; }
    /// <summary>Called before every read of a file (a test holds a copy here).</summary>
    public Action? OnRead { get; set; }

    public FakeDisk Folder(string path) { Nodes[path] = new(true, []); return this; }
    public FakeDisk File(string path, params byte[] data) { Nodes[path] = new(false, data); return this; }
    public FakeDisk LinkTo(string path, string target) { Nodes[path] = new(false, [], target); return this; }

    public byte[]? Read(string path) => Nodes.TryGetValue(path, out var n) && !n.Folder ? n.Data : null;
    public string[] Under(string folder) => [.. Nodes.Keys.Where(k => k.StartsWith(folder + "/", StringComparison.Ordinal)).Select(k => k[(folder.Length + 1)..]).Order(StringComparer.Ordinal)];
}

internal sealed class FakeLogin(FakeDisk disk) : ISftpSource
{
    private bool _broken;

    public string Home => "/home/t";

    private T On<T>(Func<T> call)
    {
        if (_broken) throw new IOException("the line is gone");
        lock (disk.Gate) return call();
    }

    private string Real(string path) => disk.Nodes.TryGetValue(path, out var n) && n.Link is { } to ? Real(to) : path;

    private static string Parent(string path) => path[..Math.Max(1, path.LastIndexOf('/'))];

    private static string NameOf(string path) => path[(path.LastIndexOf('/') + 1)..];

    private static SftpEntry Of(string name, FakeDisk.Node n) => new(name, n.Folder, n.Link is not null, n.Folder ? 0 : n.Data.Length, DateTimeOffset.UnixEpoch);

    public IReadOnlyList<SftpEntry> List(string directory, int max) => On(() =>
    {
        var dir = Real(directory);
        if (!disk.Nodes.TryGetValue(dir, out var at) || !at.Folder) throw new IOException("no folder");
        // a hostile computer may name an entry anything: a key "<folder>/\0<name>" is listed as <name>
        var prefix = dir.TrimEnd('/') + "/";
        return (IReadOnlyList<SftpEntry>)[.. disk.Nodes.Where(p => p.Key != "/" && p.Key.StartsWith(prefix, StringComparison.Ordinal))
            .Select(p => (Tail: p.Key[prefix.Length..], p.Value))
            .Where(p => p.Tail.StartsWith('\0') || !p.Tail.Contains('/'))
            .Select(p => Of(p.Tail.TrimStart('\0'), p.Value)).Take(max)];
    });

    public SftpEntry? Stat(string path) => On(() => disk.Nodes.TryGetValue(Real(path), out var n) ? Of(NameOf(path), n) : null);

    public Stream OpenRead(string path) => On(() =>
    {
        var real = Real(path);
        var data = disk.Read(real) ?? throw new IOException("no file");
        if (disk.CutRead is { } cut && cut.Path == real) data = data[..cut.After];
        return new Slow(data, disk);
    });

    // one byte at a time: a test can stop a copy between two
    private sealed class Slow(byte[] data, FakeDisk disk) : MemoryStream(data)
    {
        public override int Read(byte[] buffer, int offset, int count) { disk.OnRead?.Invoke(); return base.Read(buffer, offset, Math.Min(count, 1024)); }
        public override int Read(Span<byte> buffer) { disk.OnRead?.Invoke(); return base.Read(buffer[..Math.Min(buffer.Length, 1024)]); }
        public override ValueTask<int> ReadAsync(Memory<byte> buffer, CancellationToken cancellationToken = default) => ValueTask.FromResult(Read(buffer.Span));
    }

    public void WriteNew(string path, Stream data)
    {
        On(() =>
        {
            if (disk.Nodes.ContainsKey(path)) throw new IOException("exists");
            if (!disk.Nodes.TryGetValue(Real(Parent(path)), out var at) || !at.Folder) throw new IOException("no folder");
            disk.Nodes[path] = new(false, []);
            return true;
        });
        var held = new MemoryStream();
        var buffer = new byte[4];
        int n;
        while ((n = data.Read(buffer, 0, buffer.Length)) > 0)
        {
            held.Write(buffer, 0, n);
            lock (disk.Gate) disk.Nodes[path] = new(false, held.ToArray());
            if (disk.CutWriteAfter is { } cut && held.Length >= cut) { _broken = true; throw new IOException("the line broke"); }
        }
    }

    public void MakeDirectory(string path) => On(() => disk.Nodes.TryAdd(path, new(true, [])) ? true : throw new IOException("exists"));

    public void Rename(string from, string to) => On(() =>
    {
        if (disk.Nodes.ContainsKey(to)) throw new IOException("exists");
        disk.Nodes[to] = disk.Nodes[from];
        return disk.Nodes.Remove(from);
    });

    public bool TryReplace(string from, string to) => On(() =>
    {
        if (!disk.Posix) return false;
        disk.Nodes[to] = disk.Nodes[from];
        disk.Nodes.Remove(from);
        return true;
    });

    public void DeleteFile(string path) => On(() => disk.Nodes.Remove(path));

    public void Dispose() { }
}

/// <summary>Computers by address; the key each shows is <see cref="Key"/>.</summary>
internal sealed class FakeComputers : ISftpConnector
{
    public static readonly SshHostKey Key = new("ssh-ed25519", "SHA256:made-up-key-1");
    public ConcurrentDictionary<string, FakeDisk> Disks { get; } = new();

    public FakeDisk Disk(string address) => Disks.GetOrAdd(address, _ => new FakeDisk());

    public Task<ISftpSource> ConnectAsync(SshConnectOptions options, string? storedHostKey, CancellationToken ct)
    {
        if (!SftpHostKey.Allows(storedHostKey, Key)) throw new SshException(SshFailure.HostKeyRejected, "no");
        return Task.FromResult<ISftpSource>(new FakeLogin(Disk(options.Host)));
    }
}
