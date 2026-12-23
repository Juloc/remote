using Remote.Integrations.Ssh;

namespace Remote.Tests.Sessions;

/// <summary>The swap both writers use (the upload through a terminal and the copy): the old file is not deleted before the new one stands under its name.</summary>
public sealed class SftpSwapTests
{
    private static (Dictionary<string, string> Files, List<string> Left) Run(bool atomic, Func<string, string, bool>? fails = null)
    {
        var files = new Dictionary<string, string> { ["/a"] = "old", ["/part"] = "new" };
        var left = new List<string>();
        void Rename(string from, string to)
        {
            if (fails?.Invoke(from, to) == true) throw new IOException("no");
            files.Add(to, files[from]);
            files.Remove(from);
        }
        try
        {
            SftpSwap.Run((from, to) => { if (!atomic) return false; files[to] = files[from]; files.Remove(from); return true; }, Rename, p => files.Remove(p), "/part", "/a", "/aside", left.Add);
        }
        catch (IOException) { files["failed"] = "yes"; }
        return (files, left);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public void The_new_file_takes_the_name(bool atomic)
    {
        var (files, left) = Run(atomic);
        Assert.Equal(new Dictionary<string, string> { ["/a"] = "new" }, files);
        Assert.Empty(left);
    }

    [Fact]
    public void When_the_new_one_cannot_take_its_place_the_old_one_comes_back()
    {
        var (files, left) = Run(atomic: false, (from, _) => from == "/part");
        Assert.Equal(("old", "new", "yes"), (files["/a"], files["/part"], files["failed"]));
        Assert.Empty(left);
    }

    [Fact]
    public void When_it_cannot_come_back_it_is_named()
    {
        var (files, left) = Run(atomic: false, (from, _) => from is "/part" or "/aside");
        Assert.Equal("old", files["/aside"]);
        Assert.Equal(["/aside"], left);
    }
}
