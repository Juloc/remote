using Remote.Integrations.Ssh;
using Remote.Sessions;

namespace Remote.Tests.Sessions;

/// <summary>The one way a file is written to a computer (docs/DECISIONS.md 40): a part first, renamed when whole, the old file never lost, the part removed after a fault.</summary>
public sealed class SftpWriterTests
{
    private const string In = "/home/t/in";
    private static readonly byte[] Old = [9, 9], New = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

    private static FakeDisk Disk() => new FakeDisk().Folder(In).File(In + "/a.txt", Old);

    private static SftpWriter Writer(FakeDisk disk) => new(new FakeLogin(disk), _ => Task.FromResult<ISftpSource?>(new FakeLogin(disk)));

    private static Task<string> Place(SftpWriter writer, string name, string conflict, byte[]? data = null, long? length = null, CancellationToken ct = default) =>
        writer.PlaceAsync(In, name, new MemoryStream(data ?? New), length ?? (data ?? New).Length, conflict, _ => { }, ct);

    [Fact]
    public async Task The_bytes_arrive_under_the_name_and_no_part_is_left()
    {
        var disk = Disk();
        Assert.Equal("b.bin", await Place(Writer(disk), "b.bin", CopyConflicts.Ask));
        Assert.Equal(New, disk.Read(In + "/b.bin"));
        Assert.Equal(["a.txt", "b.bin"], disk.Under(In));
    }

    [Fact]
    public async Task Ask_refuses_with_the_name_and_keeps_the_old_file()
    {
        var disk = Disk();
        var e = await Assert.ThrowsAsync<CopyFailed>(() => Place(Writer(disk), "a.txt", CopyConflicts.Ask));
        Assert.Equal((CopyCodes.Exists, "a.txt"), (e.Code, e.Name));
        Assert.Equal(Old, disk.Read(In + "/a.txt"));
        Assert.Equal(["a.txt"], disk.Under(In));
    }

    [Fact]
    public async Task KeepBoth_numbers_the_new_one()
    {
        var disk = Disk();
        Assert.Equal("a (2).txt", await Place(Writer(disk), "a.txt", CopyConflicts.KeepBoth));
        Assert.Equal("a (3).txt", await Place(Writer(disk), "a.txt", CopyConflicts.KeepBoth));
        Assert.Equal(Old, disk.Read(In + "/a.txt"));
        Assert.Equal(New, disk.Read(In + "/a (2).txt"));
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task Replace_swaps_with_or_without_an_atomic_rename(bool posix)
    {
        var disk = Disk();
        disk.Posix = posix;
        Assert.Equal("a.txt", await Place(Writer(disk), "a.txt", CopyConflicts.Replace));
        Assert.Equal(New, disk.Read(In + "/a.txt"));
        Assert.Equal(["a.txt"], disk.Under(In));
    }

    [Fact]
    public async Task A_break_in_the_middle_leaves_no_half_file_and_the_old_one_whole_the_part_is_removed_on_a_new_login()
    {
        var disk = Disk();
        disk.CutWriteAfter = 4;
        var writer = Writer(disk);
        var e = await Assert.ThrowsAsync<CopyFailed>(() => Place(writer, "a.txt", CopyConflicts.Replace));
        Assert.Equal(CopyCodes.WriteFailed, e.Code);
        Assert.Null(writer.PartLeft);
        Assert.Equal(Old, disk.Read(In + "/a.txt"));
        Assert.Equal(["a.txt"], disk.Under(In));
    }

    [Fact]
    public async Task A_part_that_cannot_be_removed_is_named()
    {
        var disk = Disk();
        disk.CutWriteAfter = 4;
        var writer = new SftpWriter(new FakeLogin(disk), _ => Task.FromResult<ISftpSource?>(null));
        await Assert.ThrowsAsync<CopyFailed>(() => Place(writer, "b.bin", CopyConflicts.Ask));
        Assert.StartsWith(".b.bin" + CopyNames.PartMark, writer.PartLeft);
        Assert.Null(disk.Read(In + "/b.bin"));
    }

    [Theory]
    [InlineData(11)]        // the source ended early
    [InlineData(9)]         // the source gave more than it said
    public async Task A_length_that_is_not_right_is_never_renamed(int said)
    {
        var disk = Disk();
        var e = await Assert.ThrowsAsync<CopyFailed>(() => Place(Writer(disk), "a.txt", CopyConflicts.Replace, length: said));
        Assert.Equal(CopyCodes.Length, e.Code);
        Assert.Equal(Old, disk.Read(In + "/a.txt"));
        Assert.Equal(["a.txt"], disk.Under(In));
    }

    [Fact]
    public async Task A_cancel_removes_the_part()
    {
        var disk = Disk();
        using var stop = new CancellationTokenSource();
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => Writer(disk).PlaceAsync(In, "b.bin", new MemoryStream(New), New.Length, CopyConflicts.Ask, _ => stop.Cancel(), stop.Token));
        Assert.Equal(["a.txt"], disk.Under(In));
    }

    [Theory]
    [InlineData("..")]
    [InlineData(".")]
    [InlineData("")]
    [InlineData("a/b")]
    [InlineData("../x")]
    [InlineData("a\\b")]
    [InlineData("a\nb")]
    public void A_name_from_another_computer_is_one_segment_or_nothing(string name) => Assert.False(CopyNames.Valid(name));

    [Fact]
    public void Temporary_and_numbered_names_stay_names_a_computer_takes()
    {
        var long_ = new string('ü', 127) + "x";         // 255 bytes, the longest name
        Assert.True(CopyNames.Valid(long_));
        Assert.True(CopyNames.Valid(CopyNames.Part(long_)));
        Assert.True(CopyNames.Valid(CopyNames.Numbered(long_, 2, folder: false)));
        Assert.Equal(".env (2)", CopyNames.Numbered(".env", 2, folder: false));
        Assert.Equal("v1.2 (2)", CopyNames.Numbered("v1.2", 2, folder: true));
        Assert.Equal("a.tar (2).gz", CopyNames.Numbered("a.tar.gz", 2, folder: false));
    }
}
