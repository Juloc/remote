using Remote.Integrations.Display.Rdp.Drive;

namespace Remote.Tests.Engine.DriveTests;

// Decision 25: each person's sessions see only their own subfolder of the root. Real folders and symlinks in a temp directory.
[System.Runtime.Versioning.SupportedOSPlatform("linux")]
public sealed class DriveRootPersonTests : IDisposable
{
    private const string A = "11111111-1111-1111-1111-111111111111", B = "22222222-2222-2222-2222-222222222222";

    private readonly string _base = Path.Combine(Path.GetTempPath(), "julos-person-" + Guid.NewGuid().ToString("N")[..8]);
    private readonly string _root;
    private readonly string _outside;

    public DriveRootPersonTests()
    {
        Assert.SkipUnless(OperatingSystem.IsLinux(), "the drive is Linux only");
        _root = Path.Combine(_base, "root");
        _outside = Path.Combine(_base, "outside");
        Directory.CreateDirectory(_root);
        Directory.CreateDirectory(_outside);
        File.WriteAllText(Path.Combine(_outside, "secret.txt"), "TOP SECRET");
    }

    public void Dispose()
    {
        try { Directory.Delete(_base, true); }
        catch (IOException) { /* egal */ }
    }

    private DriveRoot Root() => DriveRoot.FromSetting(_root);

    [Fact]
    public void The_subfolder_is_created_on_first_use_for_the_owner_only()
    {
        var drive = Root().For(A, writable: false);

        Assert.NotNull(drive);
        Assert.Equal(Path.Combine(DriveJail.RealPath(_root)!, A), drive.Root);
        Assert.True(Directory.Exists(drive.Root));
        Assert.Equal(UnixFileMode.UserRead | UnixFileMode.UserWrite | UnixFileMode.UserExecute, File.GetUnixFileMode(drive.Root));
        Assert.Equal(drive.Root, Root().For(A, false)!.Root);       // the second time: the same folder
    }

    [Fact]
    public void A_person_never_gets_the_root_itself()
    {
        Assert.NotEqual(DriveJail.RealPath(_root), Root().For(A, true)!.Root);
        Assert.Null(Root().For(null, false));
        Assert.Null(Root().For("", false));
        Assert.Null(DriveRoot.Off.For(A, false));
    }

    [Fact]
    public void Person_A_cannot_see_or_open_person_Bs_files()
    {
        var driveB = Root().For(B, true)!;
        File.WriteAllText(Path.Combine(driveB.Root, "private.txt"), "B only");
        var driveA = Root().For(A, true)!;
        using var fs = new JailFs(DriveJail.TryCreate(driveA.Root, out _)!);

        Assert.Empty(Directory.GetFileSystemEntries(driveA.Root));
        Assert.Null(DriveJail.TryCreate(driveA.Root, out _)!.Resolve("\\" + B + "\\private.txt", out _) is { } p && File.Exists(p) ? "found" : null);
        Assert.Null(fs.Open([B, "private.txt"], write: false, create: false, out _));
        Assert.Null(fs.Open(["..", B, "private.txt"], write: false, create: false, out _));
        Assert.Null(DriveJail.Segments("\\..\\" + B + "\\private.txt"));
        using var own = fs.Open([], write: false, create: false, out _);
        Assert.NotNull(own);
    }

    [Theory]
    [InlineData("a/b")]
    [InlineData("..")]
    [InlineData(".")]
    [InlineData("../x")]
    [InlineData("a\\b")]
    [InlineData("-leading")]
    [InlineData("name with space")]
    [InlineData("a.b")]
    [InlineData("äbc")]
    [InlineData("abc\0")]
    [InlineData("")]
    public void An_id_with_other_characters_is_refused(string id)
    {
        Assert.False(DriveRoot.IsSafePersonId(id));
        Assert.Null(Root().For(id, false));
        Assert.Empty(Directory.GetFileSystemEntries(_root));
    }

    [Fact]
    public void A_too_long_id_is_refused()
    {
        Assert.Null(Root().For(new string('a', DriveRoot.MaxPersonIdLength + 1), false));
        Assert.NotNull(Root().For(new string('a', DriveRoot.MaxPersonIdLength), false));
    }

    [Fact]
    public void A_symlink_at_the_place_of_the_subfolder_is_refused()
    {
        Directory.CreateSymbolicLink(Path.Combine(_root, A), _outside);

        Assert.Null(Root().For(A, false));
        Assert.Equal("TOP SECRET", File.ReadAllText(Path.Combine(_outside, "secret.txt")));
    }

    [Fact]
    public void A_symlink_to_another_persons_folder_is_refused()
    {
        var b = Root().For(B, false)!.Root;
        Directory.CreateSymbolicLink(Path.Combine(_root, A), b);

        Assert.Null(Root().For(A, false));
    }

    [Fact]
    public void A_file_at_the_place_of_the_subfolder_is_refused()
    {
        File.WriteAllText(Path.Combine(_root, A), "x");

        Assert.Null(Root().For(A, false));
    }
}
