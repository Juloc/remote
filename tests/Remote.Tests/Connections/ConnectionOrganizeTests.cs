using System.Text.Json.Nodes;
using Remote.Connections;

namespace Remote.Tests.Connections;

/// <summary>The folder, the own icon and the order of a connection (wave W2): the input checks, the vault entry, and old entries without the fields.</summary>
public class ConnectionOrganizeTests
{
    private static ConnectionInput Ssh() => new(null, 0, "Box", "ssh", Address: "192.0.2.11");

    private static IReadOnlyDictionary<string, string>? Fields(ConnectionInput input) => input.Clean().Check.Error?.Fields;

    [Fact]
    public void A_folder_is_optional_trimmed_and_at_most_60_long()
    {
        Assert.Equal("", Ssh().Clean().Value.Folder);
        Assert.Equal("Work", (Ssh() with { Folder = "  Work " }).Clean().Value.Folder);
        Assert.Null(Fields(Ssh() with { Folder = new string('x', 60) }));
        Assert.Equal("too_long", Fields(Ssh() with { Folder = new string('x', 61) })!["folder"]);
        Assert.Equal("invalid", Fields(Ssh() with { Folder = "a\nb" })!["folder"]);
    }

    [Fact]
    public void An_old_vault_entry_without_the_new_fields_reads_unchanged()
    {
        var old = JsonNode.Parse("""
            {"v":1,"name":"Box","kind":"ssh","hostId":null,"address":"192.0.2.11","port":22,"user":"bob","domain":"","notes":"","layout":"de","resolution":"",
             "driveShare":false,"driveWrite":false,"sound":true,"performance":false,"ssh":{"program":"shell","workDir":"","keepAlive":false,"command":""},
             "askEachTime":false,"secret":{"password":"","privateKey":"","passphrase":""},"trust":{"hostKey":null,"cert":null}}
            """);
        var read = ConnectionJson.Read(Guid.NewGuid(), old)!.Connection;
        Assert.Equal(("Box", "bob", ""), (read.Name, read.User, read.Folder));
    }

    [Fact]
    public void The_folder_is_written_only_when_there_is_one_and_comes_back()
    {
        var plain = ConnectionJson.Write(new StoredConnection(Ssh().Clean().Value with { Id = Guid.NewGuid() }, ConnectionSecret.None));
        Assert.False(plain.ContainsKey("folder"));
        var filed = Ssh().Clean().Value with { Id = Guid.NewGuid(), Folder = "Work" };
        var node = ConnectionJson.Write(new StoredConnection(filed, ConnectionSecret.None));
        Assert.Equal("Work", ConnectionJson.Read(filed.Id, node)!.Connection.Folder);
    }

    [Fact]
    public void An_own_icon_is_one_of_the_list_or_empty_and_every_one_is_in_the_sprite()
    {
        Assert.Equal("", Ssh().Clean().Value.Icon);
        Assert.Equal("bot", (Ssh() with { Icon = "bot" }).Clean().Value.Icon);
        Assert.Equal("invalid", Fields(Ssh() with { Icon = "house-loan" })!["icon"]);       // a sprite icon that is not offered
        Assert.Equal("invalid", Fields(Ssh() with { Icon = "<script>" })!["icon"]);
        foreach (var icon in ConnectionRules.Icons) Assert.True(Base.Ui.IconSprite.Has(icon), icon);
    }

    [Fact]
    public void An_icon_in_the_vault_that_is_not_offered_is_not_drawn()
    {
        var c = Ssh().Clean().Value with { Id = Guid.NewGuid(), Icon = "star" };
        var node = ConnectionJson.Write(new StoredConnection(c, ConnectionSecret.None));
        Assert.Equal("star", ConnectionJson.Read(c.Id, node)!.Connection.Icon);
        node["icon"] = "nonsense";
        Assert.Equal("", ConnectionJson.Read(c.Id, node)!.Connection.Icon);
        Assert.Equal("terminal", ConnectionKinds.IconOf("ssh"));
    }
}
