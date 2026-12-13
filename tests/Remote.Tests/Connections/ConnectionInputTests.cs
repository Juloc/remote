using Remote.Connections;

namespace Remote.Tests.Connections;

public class ConnectionInputTests
{
    private static ConnectionInput Rdp() => new(null, 0, "Office PC", "rdp", Address: "192.0.2.10");

    private static IReadOnlyDictionary<string, string>? Fields(ConnectionInput input) => input.Clean().Check.Error?.Fields;

    [Fact]
    public void A_good_desktop_takes_the_default_port_and_keeps_its_options()
    {
        var (value, _, check) = (Rdp() with { Domain = "CORP", Layout = "en-us", Resolution = "1920x1080", DriveShare = true, DriveWrite = true, Performance = true }).Clean();
        Assert.True(check.Ok);
        Assert.Equal(3389, value.Port);
        Assert.Equal(("CORP", "en-us", "1920x1080", true, true, true), (value.Domain, value.Layout, value.Resolution, value.DriveShare, value.DriveWrite, value.Performance));
    }

    [Theory]
    [InlineData("rdp", 3389)]
    [InlineData("vnc", 5900)]
    [InlineData("ssh", 22)]
    public void The_port_defaults_by_kind(string kind, int port) => Assert.Equal(port, (Rdp() with { Kind = kind }).Clean().Value.Port);

    [Theory]
    [InlineData(0)]
    [InlineData(65536)]
    [InlineData(-1)]
    public void A_port_outside_1_to_65535_is_wrong(int port) => Assert.Equal("out_of_range", Fields(Rdp() with { Port = port })!["port"]);

    [Fact]
    public void A_host_or_an_address_is_required_and_a_machine_alone_is_enough()
    {
        Assert.Equal("required", Fields(Rdp() with { Address = "  " })!["address"]);
        Assert.Null(Fields(Rdp() with { Address = null, HostId = Guid.NewGuid() }));
        Assert.Equal("invalid", Fields(Rdp() with { Address = "bad host/path" })!["address"]);
    }

    [Fact]
    public void The_name_is_required_and_at_most_60_long_and_every_wrong_field_is_named_at_once()
    {
        var fields = Fields(new ConnectionInput(null, 0, new string('x', 61), "telnet", Address: "", Port: 0))!;
        Assert.Equal("too_long", fields["name"]);
        Assert.Equal("invalid", fields["kind"]);
        Assert.Equal("required", fields["address"]);
        Assert.Equal("out_of_range", fields["port"]);
        Assert.Equal("required", Fields(Rdp() with { Name = " " })!["name"]);
    }

    [Fact]
    public void A_new_connection_has_version_0_and_a_change_has_the_version_it_read()
    {
        Assert.Equal("invalid", Fields(Rdp() with { Version = 3 })!["version"]);
        Assert.Equal("invalid", Fields(Rdp() with { Id = Guid.NewGuid(), Version = 0 })!["version"]);
        Assert.Null(Fields(Rdp() with { Id = Guid.NewGuid(), Version = 3 }));
    }

    [Fact]
    public void A_terminal_checks_what_starts_and_where_and_has_no_picture_settings()
    {
        var ssh = new ConnectionInput(null, 0, "Server", "ssh", Address: "192.0.2.11", Program: "claude", WorkDir: "~/projects", KeepAlive: true);
        var (value, _, check) = ssh.Clean();
        Assert.True(check.Ok);
        Assert.Equal(("claude", "~/projects", true), (value.Program, value.WorkDir, value.KeepAlive));
        Assert.Equal("", value.Resolution);          // a terminal has no picture to size
        Assert.Equal("resolution", Fields(ssh with { Resolution = "1920x1080" })!.Keys.Single());   // and a resolution for it is refused (decision 22)
        Assert.Equal("program", Fields(ssh with { Program = "emacs" })!.Keys.Single());
        Assert.Equal("workDir", Fields(ssh with { WorkDir = "a b; rm" })!.Keys.Single());
        Assert.Equal("command", Fields(ssh with { Program = "custom", Command = "" })!.Keys.Single());
        Assert.Null(Fields(ssh with { Program = "custom", Command = "htop" }));
    }

    [Fact]
    public void A_field_of_another_kind_is_wrong_not_dropped()
    {
        Assert.Equal(["keepAlive", "program", "workDir"], Fields(Rdp() with { Program = "claude", WorkDir = "/x", KeepAlive = true })!.Keys.OrderBy(k => k).ToArray());
        Assert.Equal(["domain", "layout"], Fields(Rdp() with { Kind = "ssh", Domain = "CORP", Layout = "fr" })!.Keys.OrderBy(k => k).ToArray());
        Assert.Equal("invalid", Fields(Rdp() with { Kind = "ssh", DriveShare = true })!["driveShare"]);
        Assert.Equal("invalid", Fields(Rdp() with { Kind = "vnc", Domain = "CORP" })!["domain"]);
        Assert.Null(Fields(Rdp() with { Kind = "ssh", Layout = "de", Program = "shell" }));      // the defaults a form without script posts
        var (ssh, _, _) = (Rdp() with { Kind = "ssh" }).Clean();
        Assert.Equal(("", "de"), (ssh.Domain, ssh.Layout));
        Assert.Equal("invalid", Fields(Rdp() with { Layout = "xx" })!["layout"]);
        Assert.Equal("invalid", Fields(Rdp() with { Resolution = "10x10" })!["resolution"]);
        Assert.Equal("invalid", Fields(Rdp() with { Domain = "a b" })!["domain"]);
    }

    [Fact]
    public void Secrets_are_checked_a_private_key_is_for_a_terminal_and_asking_each_time_stores_none()
    {
        Assert.Equal("too_long", Fields(Rdp() with { Password = new string('p', 257) })!["password"]);
        Assert.Equal("invalid", Fields(Rdp() with { PrivateKey = "-----BEGIN OPENSSH PRIVATE KEY-----" })!["privateKey"]);
        var ssh = Rdp() with { Kind = "ssh" };
        Assert.Equal("invalid", Fields(ssh with { PrivateKey = "not a key" })!["privateKey"]);
        Assert.Null(Fields(ssh with { PrivateKey = "-----BEGIN OPENSSH PRIVATE KEY-----\nMADEUP\n-----END OPENSSH PRIVATE KEY-----", Passphrase = "made up" }));
        Assert.Equal("invalid", Fields(Rdp() with { AskEachTime = true, Password = "x" })!["askEachTime"]);
        Assert.Null(Fields(Rdp() with { AskEachTime = true }));
    }

    [Fact]
    public void Printing_a_secret_or_a_stored_connection_never_shows_it()
    {
        var secret = new ConnectionSecret("hunter2-made-up", "-----BEGIN KEY-----", "phrase-made-up");
        var text = new StoredConnection(Rdp().Clean().Value, secret).ToString() + secret;
        Assert.DoesNotContain("hunter2", text);
        Assert.DoesNotContain("phrase-made-up", text);
        Assert.DoesNotContain("BEGIN", text);
        Assert.DoesNotContain("jos_made-up-key", FakeDoors.Access.ToString());
    }

    [Theory]
    [InlineData("CORP\\")]
    [InlineData("  CORP\\  ")]
    public void A_name_with_nothing_after_the_backslash_is_not_a_user(string user) => Assert.Equal("invalid", Fields(Rdp() with { User = user })!["user"]);

    [Fact]
    public void A_domain_and_a_user_written_together_are_fine() => Assert.Null(Fields(Rdp() with { User = "CORP\\anna" }));
}
