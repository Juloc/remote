using System.Text.Json.Nodes;
using Remote.Connections;
using Remote.Integrations.JulOs;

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

    // ---- the order ----

    [Fact]
    public void A_position_is_optional_and_between_1_and_9999()
    {
        Assert.Null(Ssh().Clean().Value.Position);
        Assert.Equal(3, (Ssh() with { Position = 3 }).Clean().Value.Position);
        Assert.Equal("out_of_range", Fields(Ssh() with { Position = 0 })!["position"]);
        Assert.Equal("out_of_range", Fields(Ssh() with { Position = 10000 })!["position"]);
        var node = ConnectionJson.Write(new StoredConnection(Ssh().Clean().Value with { Id = Guid.NewGuid() }, ConnectionSecret.None));
        Assert.False(node.ContainsKey("position"));
    }

    [Fact]
    public void The_list_sorts_by_position_then_name_and_those_without_a_position_come_last()
    {
        var rows = new[] { Row("Zed", 1), Row("Alpha", null), Row("Mid", 2), Row("Beta", null) };
        Assert.Equal(["Zed", "Mid", "Alpha", "Beta"], ConnectionOrder.Sort(rows).Select(r => r.Connection.Name));
    }

    [Fact]
    public void Move_swaps_with_the_neighbour_in_the_same_group_only_and_numbers_the_group()
    {
        var host = Guid.NewGuid();
        var a = Row("A", 1, host); var b = Row("B", 2, host); var c = Row("C", null, host); var other = Row("Other", 5, Guid.NewGuid());
        var changes = ConnectionOrder.Move([a, b, c, other], c.Connection.Id, -1)!;
        Assert.Equal([(c.Connection.Id, 2), (b.Connection.Id, 3)], changes);          // A stays 1: not returned; the other machine is never touched
        Assert.Empty(ConnectionOrder.Move([a, b, c, other], a.Connection.Id, -1)!);   // at the top: nothing
        Assert.Empty(ConnectionOrder.Move([a, b, c, other], c.Connection.Id, 1)!);    // at the bottom: nothing
        Assert.Null(ConnectionOrder.Move([a, b, c], other.Connection.Id, -1));        // not among the person's own
    }

    [Fact]
    public void With_folders_the_group_is_the_folder()
    {
        var a = Row("A", 1, folder: "Work"); var b = Row("B", 2, folder: "Home"); var c = Row("C", 2, folder: "Work");
        var changes = ConnectionOrder.Move([a, b, c], c.Connection.Id, -1)!;
        Assert.Equal([(c.Connection.Id, 1), (a.Connection.Id, 2)], changes);
    }

    [Fact]
    public async Task Moving_writes_only_the_position_keeps_the_secret_and_refuses_a_connection_that_is_not_the_persons()
    {
        var doors = new FakeDoors();
        var book = new ConnectionBook(doors);
        var ids = new List<Guid>();
        foreach (var name in new[] { "One", "Two", "Three" })
            ids.Add((await book.SaveAsync(FakeDoors.Access, new ConnectionInput(null, 0, name, "ssh", Address: "192.0.2.11", Password: "made-up-pw"), default)).Value.Id);
        // the names sort One, Three, Two and no connection has a position yet: "Two" moves up and the group is numbered
        var moved = await book.MoveAsync(FakeDoors.Access, ids[1], -1, default);
        Assert.True(moved.Ok);
        var after = (await book.ListAsync(FakeDoors.Access, default)).Value.Connections.Select(r => r.Connection.Name).ToList();
        Assert.Equal(["One", "Two", "Three"], after);
        Assert.Equal("made-up-pw", (await book.OpenAsync(FakeDoors.Access, ids[1], default)).Value.Secret.Password);

        var puts = doors.Calls.Count(x => x.StartsWith("put"));
        var stranger = await book.MoveAsync(FakeDoors.Access, Guid.NewGuid(), -1, default);
        Assert.Equal("not_found", stranger.Error!.Code);
        Assert.Equal(puts, doors.Calls.Count(x => x.StartsWith("put")));              // nothing was written
        Assert.Equal("invalid", new MoveInput(ids[0], 2).Check()!.Code);
    }

    private static ConnectionRow Row(string name, int? position, Guid? host = null, string folder = "") =>
        new(Ssh().Clean().Value with { Id = Guid.NewGuid(), Name = name, Position = position, HostId = host, Folder = folder }, 1, DateTimeOffset.UnixEpoch, null, null);

    // ---- Claude / Codex from a terminal connection ----

    [Fact]
    public void A_terminal_gives_a_claude_or_codex_connection_without_its_login_or_trust()
    {
        var source = new Connection(Guid.NewGuid(), "Server", "ssh", Guid.NewGuid(), "192.0.2.11", 2222, "bob", "", "private note", "de", "", false, false, true, false, "shell", "~/work", true, "", false, true, true, "SHA256:abc", null, Guid.NewGuid().ToString("D"),
            Folder: "Work", Position: 3);
        var claude = ConnectionForm.Prefill(source, "claude")!;
        Assert.Equal(("Server \u00b7 Claude", "claude", "ssh", source.HostId, "192.0.2.11", 2222, "bob", "~/work"), (claude.Name, claude.Program, claude.Kind, claude.HostId, claude.Address, claude.Port, claude.User, claude.WorkDir));
        Assert.Equal((false, false, false, null, null, null, "", Guid.Empty), (claude.HasPassword, claude.HasKey, claude.AskEachTime, claude.HostKey, claude.VaultItem, claude.Position, claude.Notes, claude.Id));
        Assert.Equal("codex", ConnectionForm.Prefill(source, "codex")!.Program);
        Assert.Equal("Server \u00b7 Codex", ConnectionForm.Prefill(source, "codex")!.Name);
    }

    [Fact]
    public void Only_a_terminal_and_only_claude_or_codex_give_a_prefill_and_a_long_name_is_cut_to_fit()
    {
        var rdp = Ssh().Clean().Value with { Kind = "rdp" };
        Assert.Null(ConnectionForm.Prefill(rdp, "claude"));
        Assert.Null(ConnectionForm.Prefill(Ssh().Clean().Value, "custom"));
        Assert.Null(ConnectionForm.Prefill(Ssh().Clean().Value, null));
        var long60 = Ssh().Clean().Value with { Name = new string('n', 60) };
        var made = ConnectionForm.Prefill(long60, "claude")!;
        Assert.True(made.Name.Length <= ConnectionRules.MaxName);
        Assert.EndsWith(" \u00b7 Claude", made.Name);
        Assert.Null(new ConnectionInput(null, 0, made.Name, "ssh", Address: "192.0.2.11", Program: "claude").Clean().Check.Error);
    }
}
