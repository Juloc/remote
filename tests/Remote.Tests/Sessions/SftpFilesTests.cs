using System.IO.Compression;
using Base.Core;
using Remote.Connections;
using Remote.Integrations.JulOs;
using Remote.Integrations.Ssh;
using Remote.Sessions;
using Remote.Tests.Connections;

namespace Remote.Tests.Sessions;

/// <summary>The file panel of an SSH connection: Range, paths, names in a ZIP, the person's own connection only and the stored host key only.</summary>
public sealed class SftpFilesTests
{
    private static readonly Guid User = Guid.NewGuid();

    [Theory]
    [InlineData("bytes=0-99", 1000, RangeKind.Single, 0, 99)]
    [InlineData("bytes=500-", 1000, RangeKind.Single, 500, 999)]
    [InlineData("bytes=-100", 1000, RangeKind.Single, 900, 999)]
    [InlineData("bytes=990-5000", 1000, RangeKind.Single, 990, 999)]
    [InlineData("BYTES=0-0", 1000, RangeKind.Single, 0, 0)]
    public void A_valid_range_is_one_part_that_fits_the_file(string header, long size, RangeKind kind, long start, long end)
    {
        var a = ByteRanges.Parse(header, size);
        Assert.Equal(kind, a.Kind);
        Assert.Equal(new ByteRange(start, end), Assert.Single(a.Ranges));
    }

    [Fact]
    public void Several_ranges_are_told_apart_and_one_that_misses_the_file_is_dropped()
    {
        var a = ByteRanges.Parse("bytes=0-9, 20-29", 100);
        Assert.Equal(RangeKind.Multiple, a.Kind);
        Assert.Equal([new ByteRange(0, 9), new ByteRange(20, 29)], a.Ranges);
        Assert.Equal(RangeKind.Single, ByteRanges.Parse("bytes=0-9,500-600", 100).Kind);
    }

    [Theory]
    [InlineData("bytes=1000-", 1000)]
    [InlineData("bytes=5000-6000", 1000)]
    [InlineData("bytes=0-", 0)]
    public void A_range_behind_the_end_is_unsatisfiable(string header, long size) => Assert.Equal(RangeKind.Unsatisfiable, ByteRanges.Parse(header, size).Kind);

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    public void No_header_is_the_whole_file(string? header) => Assert.Equal(RangeKind.None, ByteRanges.Parse(header, 10).Kind);

    [Theory]
    [InlineData("items=0-5")]
    [InlineData("bytes=abc")]
    [InlineData("bytes=9-2")]
    [InlineData("bytes=")]
    [InlineData("bytes=--5")]
    [InlineData("bytes=-0")]
    public void A_header_that_is_none_is_ignored(string header) => Assert.Equal(RangeKind.Invalid, ByteRanges.Parse(header, 100).Kind);

    [Theory]
    [InlineData("", "/data/bob", "/data/bob")]
    [InlineData("docs", "/data/bob", "/data/bob/docs")]
    [InlineData("docs//a/./b/", "/data/bob/", "/data/bob/docs/a/b")]
    [InlineData("/var/log", "/data/bob", "/var/log")]
    [InlineData("/", "/data/bob", "/")]
    public void A_path_is_relative_to_what_SFTP_shows_or_absolute_as_the_list_showed_it(string given, string home, string expected) => Assert.Equal(expected, SftpPaths.Resolve(given, home));

    [Theory]
    [InlineData("..")]
    [InlineData("a/../../etc")]
    [InlineData("/data/bob/../root")]
    [InlineData("a\\b")]
    [InlineData("a\nb")]
    public void A_path_that_climbs_or_is_odd_is_refused(string given) => Assert.Null(SftpPaths.Resolve(given, "/data/bob"));

    [Fact]
    public void A_path_that_is_too_long_is_refused() => Assert.Null(SftpPaths.Resolve(new string('a', SftpPaths.MaxLength + 1), "/data/bob"));

    [Fact]
    public void Names_in_a_ZIP_are_the_given_parts_joined_and_never_climb_or_start_at_the_root()
    {
        Assert.Equal("docs/a/b.txt", SftpPaths.ZipName(["docs", "a", "b.txt"]));
        Assert.Null(SftpPaths.ZipName(["docs", "..", "x"]));
        Assert.Null(SftpPaths.ZipName(["docs", "", "x"]));
        Assert.Null(SftpPaths.ZipName(["/etc", "passwd"]));
        Assert.Null(SftpPaths.ZipName(["docs", "a\\..\\b"]));
        Assert.Null(SftpPaths.ZipName(["docs", "a\0b"]));
        Assert.Null(SftpPaths.ZipName([]));
    }

    // ---- the person's own connection, the stored host key ----

    private sealed class FakeSource(params (string Dir, SftpEntry Entry, byte[]? Data)[] items) : ISftpSource
    {
        public string Home => "/data/bob";
        public IReadOnlyList<SftpEntry> List(string directory, int max) => directory.EndsWith("/locked") ? throw new UnauthorizedAccessException() : [.. items.Where(i => i.Dir == directory).Select(i => i.Entry).Take(max)];
        public SftpEntry? Stat(string path) => items.Where(i => (i.Dir.TrimEnd('/') + "/" + i.Entry.Name) == path).Select(i => i.Entry).FirstOrDefault();
        public Stream OpenRead(string path) => path.EndsWith("/secret") ? throw new UnauthorizedAccessException() : new MemoryStream(items.First(i => (i.Dir.TrimEnd('/') + "/" + i.Entry.Name) == path).Data ?? []);
        public void WriteNew(string path, Stream data) => throw new NotSupportedException();
        public void MakeDirectory(string path) => throw new NotSupportedException();
        public void Rename(string from, string to) => throw new NotSupportedException();
        public bool TryReplace(string from, string to) => throw new NotSupportedException();
        public void DeleteFile(string path) => throw new NotSupportedException();
        public void Dispose() { }
    }

    private sealed class FakeConnector(ISftpSource source, SshHostKey presents) : ISftpConnector
    {
        public int Calls { get; private set; }
        public Task<ISftpSource> ConnectAsync(SshConnectOptions options, string? storedHostKey, CancellationToken ct)
        {
            Calls++;
            if (!SftpHostKey.Allows(storedHostKey, presents)) throw new SshException(SshFailure.HostKeyRejected, "no");
            return Task.FromResult(source);
        }
    }

    private sealed class FixedLink(JulOsAccess access) : IJulOsLink
    {
        public ValueTask<Result<JulOsAccess>> OpenAsync(Guid userId, CancellationToken ct) => ValueTask.FromResult<Result<JulOsAccess>>(access);
    }

    private static readonly SshHostKey Key = new("ssh-ed25519", "SHA256:made-up-key-1");

    private static async Task<(SftpFiles Files, FakeConnector Connector, Guid Id, ConnectionBook Book)> Make(string? storedKey, SshHostKey presents)
    {
        var book = new ConnectionBook(new FakeDoors());
        var saved = await book.SaveAsync(FakeDoors.Access, new ConnectionInput(null, 0, "Box", "ssh", Address: "192.0.2.10", User: "bob", Password: "made-up-pw"), default);
        Assert.True(saved.Ok, saved.Error?.Code);
        if (storedKey is not null) Assert.True((await book.RememberTrustAsync(FakeDoors.Access, saved.Value.Id, TrustKind.HostKey, storedKey, default)).Ok);
        var connector = new FakeConnector(new FakeSource(), presents);
        return (new SftpFiles(new FixedLink(FakeDoors.Access), book, connector), connector, saved.Value.Id, book);
    }

    [Fact]
    public async Task A_connection_of_another_person_is_not_found_and_nothing_is_opened()
    {
        var (files, connector, _, _) = await Make(Key.Id, Key);
        var foreign = Guid.NewGuid();               // not in this person's vault
        var r = await files.OpenAsync(User, foreign, default);
        Assert.False(r.Ok);
        Assert.Equal(SftpFiles.NotFound, r.Error!.Code);
        Assert.Equal(0, connector.Calls);
    }

    [Fact]
    public async Task A_host_key_that_is_not_the_stored_one_is_refused()
    {
        var (files, _, id, _) = await Make(Key.Id, new SshHostKey("ssh-ed25519", "SHA256:another-key"));
        var r = await files.OpenAsync(User, id, default);
        Assert.False(r.Ok);
        Assert.Equal(SftpFiles.HostKey, r.Error!.Code);
    }

    [Fact]
    public async Task A_connection_without_a_stored_host_key_is_refused_too_nothing_is_trusted_here()
    {
        var (files, _, id, _) = await Make(null, Key);
        Assert.Equal(SftpFiles.HostKey, (await files.OpenAsync(User, id, default)).Error!.Code);
    }

    [Fact]
    public async Task The_stored_key_opens_the_panel()
    {
        var (files, _, id, _) = await Make(Key.Id, Key);
        var r = await files.OpenAsync(User, id, default);
        Assert.True(r.Ok, r.Error?.Code);
        Assert.Equal(id, r.Value.ConnectionId);
    }

    // ---- listing and ZIP ----

    private static SftpEntry F(string name, long size = 0) => new(name, false, false, size, DateTimeOffset.UnixEpoch);
    private static SftpEntry D(string name) => new(name, true, false, 0, DateTimeOffset.UnixEpoch);

    [Fact]
    public async Task A_listing_has_folders_first_and_a_parent_and_refuses_a_climbing_path()
    {
        var source = new FakeSource(("/data/bob", F("b.txt", 3), null), ("/data/bob", D("zdir"), null), ("/data/bob", F("a.txt", 1), null));
        var files = new SftpFiles(null!, null!, null!);
        using var login = new SftpLogin(source, Guid.NewGuid(), "Box");
        var l = (await files.ListAsync(login, "", default)).Value;
        Assert.Equal(["zdir", "a.txt", "b.txt"], l.Entries.Select(e => e.Name));
        Assert.Equal("/data", l.Parent);
        Assert.Equal(SftpFiles.BadPath, (await files.ListAsync(login, "../etc", default)).Error!.Code);
    }

    /// <summary>A stream like the one of the web server: a synchronous write is a fault.</summary>
    private sealed class AsyncOnlyStream : Stream
    {
        public MemoryStream Inner { get; } = new();
        public override void Write(byte[] buffer, int offset, int count) => throw new InvalidOperationException("Synchronous operations are disallowed.");
        public override void Write(ReadOnlySpan<byte> buffer) => throw new InvalidOperationException("Synchronous operations are disallowed.");
        public override ValueTask WriteAsync(ReadOnlyMemory<byte> buffer, CancellationToken cancellationToken = default) => Inner.WriteAsync(buffer, cancellationToken);
        public override Task WriteAsync(byte[] buffer, int offset, int count, CancellationToken cancellationToken) => Inner.WriteAsync(buffer, offset, count, cancellationToken);
        public override void Flush() => throw new InvalidOperationException("Synchronous operations are disallowed.");
        public override Task FlushAsync(CancellationToken cancellationToken) => Task.CompletedTask;
        public override bool CanRead => false;
        public override bool CanSeek => false;
        public override bool CanWrite => true;
        public override long Length => throw new NotSupportedException();
        public override long Position { get => throw new NotSupportedException(); set => throw new NotSupportedException(); }
        public override int Read(byte[] buffer, int offset, int count) => throw new NotSupportedException();
        public override long Seek(long offset, SeekOrigin origin) => throw new NotSupportedException();
        public override void SetLength(long value) => throw new NotSupportedException();
    }

    [Fact]
    public async Task A_folder_as_ZIP_goes_out_with_awaited_writes_only_holds_safe_names_and_leaves_links_and_unreadable_files_out()
    {
        var source = new FakeSource(
            ("/data/bob/pics", F("a.txt", 2), [1, 2]), ("/data/bob/pics", D("sub"), null), ("/data/bob/pics", new SftpEntry("lnk", false, true, 0, DateTimeOffset.UnixEpoch), null),
            ("/data/bob/pics", F("secret", 5), [7]), ("/data/bob/pics", F("..", 1), [9]), ("/data/bob/pics/sub", F("b.txt", 1), [3]), ("/data/bob/pics/sub", F("x/y", 1), [4]));
        var files = new SftpFiles(null!, null!, null!);
        using var login = new SftpLogin(source, Guid.NewGuid(), "Box");
        var output = new AsyncOnlyStream();
        var counter = new TransferCount();
        await files.WriteZipAsync(login, "/data/bob/pics", "pics", output, counter, default);
        Assert.Equal((2, 3L), (counter.Files, counter.Bytes));
        output.Inner.Position = 0;
        using var zip = new ZipArchive(output.Inner, ZipArchiveMode.Read);
        var names = zip.Entries.Select(e => e.FullName).Order(StringComparer.Ordinal).ToArray();
        Assert.Equal(["NOT-INCLUDED.txt", "pics/a.txt", "pics/sub/b.txt"], names);
        Assert.All(names, n => { Assert.DoesNotContain("..", n); Assert.False(n.StartsWith('/')); });
    }

    [Fact]
    public async Task What_a_ZIP_leaves_out_is_named_in_a_file_inside_it()
    {
        var source = new FakeSource(
            ("/data/bob/pics", F("a.txt", 1), [1]), ("/data/bob/pics", F("secret", 5), [7]), ("/data/bob/pics", D("locked"), null),
            ("/data/bob/pics", new SftpEntry("lnk", false, true, 0, DateTimeOffset.UnixEpoch), null));
        var files = new SftpFiles(null!, null!, null!);
        using var login = new SftpLogin(source, Guid.NewGuid(), "Box");
        var output = new AsyncOnlyStream();

        await files.WriteZipAsync(login, "/data/bob/pics", "pics", output, new TransferCount(), default);

        output.Inner.Position = 0;
        using var zip = new ZipArchive(output.Inner, ZipArchiveMode.Read);
        var list = zip.GetEntry("NOT-INCLUDED.txt");
        Assert.NotNull(list);
        using var reader = new StreamReader(list.Open());
        var lines = (await reader.ReadToEndAsync()).Split('\n', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
        Assert.Contains("pics/secret", lines);
        Assert.Contains("pics/locked", lines);
        Assert.Contains("pics/lnk", lines);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task A_folder_beyond_a_limit_is_no_ZIP_and_nothing_goes_out(bool deep)
    {
        var items = new List<(string, SftpEntry, byte[]?)>();
        if (deep)
            for (var (i, dir) = (0, "/data/bob/big"); i <= SftpPaths.MaxDepth; i++, dir += "/d") items.Add((dir, D("d"), null));
        else
            for (var i = 0; i <= SftpPaths.MaxZipEntries; i++) items.Add(("/data/bob/big", F($"f{i}"), []));
        var files = new SftpFiles(null!, null!, null!);
        using var login = new SftpLogin(new FakeSource([.. items]), Guid.NewGuid(), "Box");
        var output = new AsyncOnlyStream();

        await Assert.ThrowsAnyAsync<Exception>(() => files.WriteZipAsync(login, "/data/bob/big", "big", output, new TransferCount(), default));

        Assert.Equal(0, output.Inner.Length);
    }

    [Fact]
    public async Task A_cut_transfer_keeps_its_count_for_the_audit_line()
    {
        var source = new FakeSource(("/data/bob/f", F("one", 4), [1, 2, 3, 4]));
        var files = new SftpFiles(null!, null!, null!);
        using var login = new SftpLogin(source, Guid.NewGuid(), "Box");
        using var cts = new CancellationTokenSource();
        var counter = new TransferCount();
        await Assert.ThrowsAnyAsync<OperationCanceledException>(async () => { cts.Cancel(); await files.WriteZipAsync(login, "/data/bob/f", "f", new AsyncOnlyStream(), counter, cts.Token); });
        Assert.Equal(0, counter.Files);
    }

    [Fact]
    public void A_person_has_two_places_for_file_requests_at_once()
    {
        var who = Guid.NewGuid();
        var a = SftpFiles.TryEnter(who); var b = SftpFiles.TryEnter(who);
        Assert.NotNull(a); Assert.NotNull(b);
        Assert.Null(SftpFiles.TryEnter(who));
        Assert.NotNull(SftpFiles.TryEnter(Guid.NewGuid()));      // another person is not held up
        a!.Dispose();
        using var c = SftpFiles.TryEnter(who);
        Assert.NotNull(c);
        b!.Dispose();
    }

    [Fact]
    public async Task A_range_of_a_file_is_copied_from_its_start()
    {
        var source = new FakeSource(("/data/bob", F("f.bin", 10), Enumerable.Range(0, 10).Select(i => (byte)i).ToArray()));
        var files = new SftpFiles(null!, null!, null!);
        using var login = new SftpLogin(source, Guid.NewGuid(), "Box");
        using var output = new MemoryStream();
        var counter = new TransferCount();
        await files.CopyRangeAsync(login, "/data/bob/f.bin", 3, 4, output, counter, default);
        Assert.Equal((1, 4L), (counter.Files, counter.Bytes));
        Assert.Equal(new byte[] { 3, 4, 5, 6 }, output.ToArray());
    }

    [Theory]
    [InlineData("127.0.0.1")]
    [InlineData("localhost")]
    [InlineData("[::1]")]
    public async Task The_panel_obeys_the_own_network_guard_of_the_shell_and_connects_to_nothing(string host)
    {
        // the refusal comes before any socket is opened: a port that nobody listens on would otherwise be "unreachable"
        var e = await Assert.ThrowsAsync<SshException>(() => new SshNetSftpConnector().ConnectAsync(new SshConnectOptions(host, 22, "bob", "made-up-pw", 80, 24), Key.Id, default));
        Assert.True(e.Failure is SshFailure.OwnNetwork or SshFailure.NotAllowed, e.Failure.ToString());
    }
}
