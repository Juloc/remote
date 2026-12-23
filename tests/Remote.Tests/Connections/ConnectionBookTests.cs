using System.Text.Json;
using System.Text.Json.Nodes;
using Base.Accounts;
using Base.Core;
using Remote.Connections;
using Remote.Integrations.JulOs;

namespace Remote.Tests.Connections;

public class ConnectionBookTests
{
    private static readonly JulOsAccess A = FakeDoors.Access;
    private static readonly Guid Server = Guid.Parse("00000000-0000-7000-8000-0000000000b1");
    private static readonly Guid Spare = Guid.Parse("00000000-0000-7000-8000-0000000000b3");

    private readonly FakeDoors _doors = new();
    private readonly ConnectionBook _book;

    public ConnectionBookTests()
    {
        _book = new ConnectionBook(_doors);
        _doors.Hosts =
        [
            new(Server, "Server", "server.example.com", "Debian 13", new HostAgent(true, "0.7.1", "linux", "server", ["desktop"], null)),
            new(Spare, "Spare", null, null, null),
        ];
    }

    private static ConnectionInput Rdp(string name = "Office PC") => new(null, 0, name, "rdp", Address: "192.0.2.10", User: "alice", Password: "hunter2-made-up");

    private async Task<SavedConnection> Save(ConnectionInput input)
    {
        var saved = await _book.SaveAsync(A, input, default);
        Assert.True(saved.Ok, saved.Error?.Code);
        return saved.Value;
    }

    [Fact]
    public async Task A_new_connection_is_one_vault_entry_with_a_schema_version_and_comes_back_whole()
    {
        var saved = await Save(Rdp() with { Domain = "CORP", Layout = "en-us", DriveShare = true });
        var entry = _doors.Vault[$"conn.{saved.Id:D}"];
        Assert.Equal(1, entry.Version);
        Assert.Equal(1, entry.Value["v"]!.GetValue<int>());
        Assert.Equal("hunter2-made-up", entry.Value["secret"]!["password"]!.GetValue<string>());

        var read = (await _book.ReadAsync(A, saved.Id, default)).Value;
        Assert.Equal((1L, "Office PC", "rdp", "192.0.2.10", 3389, "alice", "CORP", "en-us", true), (read.Version, read.Connection.Name, read.Connection.Kind, read.Connection.Address, read.Connection.Port, read.Connection.User, read.Connection.Domain, read.Connection.Layout, read.Connection.DriveShare));
        Assert.True(read.Connection.HasPassword);
        var open = (await _book.OpenAsync(A, saved.Id, default)).Value;
        Assert.Equal("hunter2-made-up", open.Secret.Password);
    }

    [Fact]
    public async Task No_two_machines_of_the_list_have_the_same_mark_and_the_session_page_shows_the_one_of_the_list()
    {
        var first = await Save(Rdp("dev"));
        await Task.Delay(5, TestContext.Current.CancellationToken);          // ids are in time only from one millisecond to the next
        var second = await Save(Rdp("dev-ssh"));
        // a page that reads one connection first (the app has just started) finds the marks of the list
        Assert.Equal("DS", (await new ConnectionBook(_doors).ReadAsync(A, second.Id, default)).Value.Connection.Mark);
        var list = (await _book.ListAsync(A, default)).Value.Connections.ToDictionary(r => r.Connection.Id, r => r.Connection.Mark);
        Assert.Equal(("DEV", "DS"), (list[first.Id], list[second.Id]));
        // it is not what the person chose, so it is never kept nor shown in the form
        Assert.Equal("", (await _book.ReadAsync(A, second.Id, default)).Value.Connection.Label);
        Assert.DoesNotContain("DS", _doors.Vault[$"conn.{second.Id:D}"].Value.ToJsonString());
        // a new name gives new letters at once
        var read = (await _book.ReadAsync(A, first.Id, default)).Value;
        Assert.True((await _book.SaveAsync(A, Rdp("Home Box") with { Id = first.Id, Version = read.Version, Password = null }, default)).Ok);
        Assert.Equal("HB", (await _book.ReadAsync(A, first.Id, default)).Value.Connection.Mark);
        Assert.Equal("DEV", (await _book.ReadAsync(A, second.Id, default)).Value.Connection.Mark);
    }

    [Fact]
    public async Task While_JulOS_does_not_answer_the_last_list_stays_and_only_for_its_person()
    {
        var gone = await Save(Rdp("Old"));
        var kept = await Save(Rdp());
        var known = (await _book.ListAsync(A, default)).Value;
        Assert.False(known.LastKnown);
        Assert.True((await _book.DeleteAsync(A, gone.Id, default)).Ok);

        _doors.VaultDown = true;
        var last = (await _book.ListAsync(A, default)).Value;
        Assert.Equal((true, "julos.unavailable"), (last.LastKnown, last.JulOsProblem));
        Assert.Equal([kept.Id], last.Connections.Select(r => r.Connection.Id));
        Assert.All(last.Connections, r => Assert.Null(r.AgentOnline));
        // another person, or another JulOS, has no such list
        Assert.Equal("julos.unavailable", (await _book.ListAsync(A with { Sub = "someone-else" }, default)).Error!.Code);

        _doors.VaultDown = false;
        Assert.False((await _book.ListAsync(A, default)).Value.LastKnown);
    }

    [Fact]
    public void A_refused_person_does_not_get_the_last_list()
    {
        var lists = new LastKnownLists();
        lists.Keep(A, new ConnectionList([], [], 0, true));
        Assert.NotNull(lists.Get(A, DoorFailure.Unavailable));
        Assert.Null(lists.Get(A, DoorFailure.Denied));
        Assert.Null(lists.Get(A, DoorFailure.Unavailable));          // and it is gone
    }

    [Fact]
    public async Task Sound_speed_and_resolution_of_the_form_and_of_the_session_menu_are_one_stored_value()
    {
        // the form saves them
        var saved = await Save(Rdp() with { Sound = false, Performance = true, Resolution = "1600x900" });
        var read = (await _book.ReadAsync(A, saved.Id, default)).Value.Connection;
        Assert.Equal((false, true, "1600x900"), (read.Sound, read.Performance, read.Resolution));
        // the session menu changes them, and the form reads the change next time
        Assert.True((await _book.ChangeSessionSettingsAsync(A, new SessionSettingsInput(saved.Id, Sound: true, Resolution: ""), default)).Ok);
        var again = (await _book.ReadAsync(A, saved.Id, default)).Value.Connection;
        Assert.Equal((true, true, ""), (again.Sound, again.Performance, again.Resolution));
        // a new desktop without the fields keeps the old default: sound on, speed off, like the window
        var plain = (await _book.ReadAsync(A, (await Save(Rdp("Plain"))).Id, default)).Value.Connection;
        Assert.Equal((true, false, ""), (plain.Sound, plain.Performance, plain.Resolution));
        // a terminal cannot be saved with them
        var bad = await _book.SaveAsync(A, new ConnectionInput(null, 0, "Box", "ssh", HostId: Server, Resolution: "1920x1080"), default);
        Assert.False(bad.Ok);
    }

    [Fact]
    public async Task Every_field_of_a_terminal_survives_the_round_trip()
    {
        var saved = await Save(new ConnectionInput(null, 0, "Box", "ssh", HostId: Server, User: "bob", Program: "custom", Command: "htop", WorkDir: "/srv", KeepAlive: true, PrivateKey: "-----BEGIN X-----\nabc\n-----END X-----", Passphrase: "made up", Notes: "line one\nline two"));
        var open = (await _book.OpenAsync(A, saved.Id, default)).Value;
        var c = open.Connection;
        Assert.Equal((Server, 22, "bob", "custom", "htop", "/srv", true, "line one\nline two"), (c.HostId, c.Port, c.User, c.Program, c.Command, c.WorkDir, c.KeepAlive, c.Notes));
        Assert.Equal(("-----BEGIN X-----\nabc\n-----END X-----", "made up"), (open.Secret.PrivateKey, open.Secret.Passphrase));
        Assert.True(c.HasKey);
    }

    [Fact]
    public async Task An_entry_of_another_schema_version_is_not_shown_and_not_overwritten()
    {
        var saved = await Save(Rdp());
        var key = $"conn.{saved.Id:D}";
        var doc = _doors.Vault[key].Value.DeepClone().AsObject();
        doc["v"] = 2;
        _doors.Vault[key] = (5, doc);
        var list = (await _book.ListAsync(A, default)).Value;
        Assert.Empty(list.Connections);
        Assert.Equal(1, list.Unreadable);
        var change = await _book.SaveAsync(A, Rdp() with { Id = saved.Id, Version = 5 }, default);
        Assert.Equal("connections.unreadable", change.Error!.Code);
        Assert.Equal(2, _doors.Vault[key].Value["v"]!.GetValue<int>());
    }

    [Fact]
    public async Task A_stale_version_is_a_conflict_and_changes_nothing()
    {
        var saved = await Save(Rdp());
        await Save(Rdp("Renamed") with { Id = saved.Id, Version = 1 });            // another device: version 2
        var late = await _book.SaveAsync(A, Rdp("Mine") with { Id = saved.Id, Version = 1 }, default);
        Assert.Equal("connections.conflict", late.Error!.Code);
        Assert.Equal("Renamed", _doors.Vault[$"conn.{saved.Id:D}"].Value["name"]!.GetValue<string>());

        // a change that comes in between the read and the write of this save is caught by the vault itself
        var again = (await _book.ReadAsync(A, saved.Id, default)).Value;
        _doors.BeforeNextPut = () => _doors.Vault[$"conn.{saved.Id:D}"] = (9, _doors.Vault[$"conn.{saved.Id:D}"].Value);
        Assert.Equal("connections.conflict", (await _book.SaveAsync(A, Rdp("Mine") with { Id = saved.Id, Version = again.Version }, default)).Error!.Code);
    }

    [Fact]
    public async Task A_secret_that_was_not_typed_stays_and_a_changed_target_drops_it()
    {
        var saved = await Save(Rdp());
        var renamed = await Save(Rdp("Other name") with { Id = saved.Id, Version = 1, Password = null });
        Assert.Equal("hunter2-made-up", (await _book.OpenAsync(A, saved.Id, default)).Value.Secret.Password);

        var moved = await Save(Rdp() with { Id = saved.Id, Version = renamed.Version, Address = "192.0.2.99", Password = null });
        Assert.False((await _book.OpenAsync(A, saved.Id, default)).Value.Connection.HasPassword);

        var typed = await Save(Rdp() with { Id = saved.Id, Version = moved.Version, Address = "192.0.2.98", Password = "new-made-up" });
        Assert.Equal("new-made-up", (await _book.OpenAsync(A, saved.Id, default)).Value.Secret.Password);

        await Save(Rdp() with { Id = saved.Id, Version = typed.Version, Address = "192.0.2.98", Password = null, ForgetSecret = true });
        Assert.False((await _book.OpenAsync(A, saved.Id, default)).Value.Connection.HasSecret);
    }

    [Fact]
    public async Task Trust_is_remembered_by_itself_survives_a_save_and_goes_with_a_changed_place()
    {
        var ssh = await Save(new ConnectionInput(null, 0, "Box", "ssh", Address: "192.0.2.11", Password: "pw-made-up"));
        Assert.True((await _book.RememberTrustAsync(A, ssh.Id, TrustKind.HostKey, "SHA256:madeup", default)).Ok);
        var read = (await _book.ReadAsync(A, ssh.Id, default)).Value;
        Assert.Equal("SHA256:madeup", read.Connection.HostKey);

        var renamed = await Save(new ConnectionInput(ssh.Id, read.Version, "Box 2", "ssh", Address: "192.0.2.11"));
        Assert.Equal("SHA256:madeup", (await _book.ReadAsync(A, ssh.Id, default)).Value.Connection.HostKey);
        await Save(new ConnectionInput(ssh.Id, renamed.Version, "Box 2", "ssh", Address: "192.0.2.12"));
        Assert.Null((await _book.ReadAsync(A, ssh.Id, default)).Value.Connection.HostKey);

        Assert.Equal("connections.trust_kind", (await _book.RememberTrustAsync(A, ssh.Id, TrustKind.Certificate, "AB:CD", default)).Error!.Code);
        var rdp = await Save(Rdp());
        Assert.True((await _book.RememberTrustAsync(A, rdp.Id, TrustKind.Certificate, "AB:CD", default)).Ok);
        Assert.Equal("AB:CD", (await _book.ReadAsync(A, rdp.Id, default)).Value.Connection.CertFingerprint);
    }

    [Fact]
    public async Task Remembering_trust_tries_again_when_a_save_came_in_between()
    {
        var rdp = await Save(Rdp());
        var key = $"conn.{rdp.Id:D}";
        _doors.BeforeNextPut = () => { var e = _doors.Vault[key]; var doc = e.Value.DeepClone().AsObject(); doc["notes"] = "changed elsewhere"; _doors.Vault[key] = (e.Version + 1, doc); };
        Assert.True((await _book.RememberTrustAsync(A, rdp.Id, TrustKind.Certificate, "AB:CD", default)).Ok);
        var read = (await _book.ReadAsync(A, rdp.Id, default)).Value.Connection;
        Assert.Equal(("AB:CD", "changed elsewhere"), (read.CertFingerprint, read.Notes));
    }

    [Fact]
    public async Task The_list_merges_the_machines_and_names_the_ones_without_a_connection()
    {
        await Save(new ConnectionInput(null, 0, "Zed", "ssh", HostId: Server));
        await Save(Rdp("alpha"));
        var list = (await _book.ListAsync(A, default)).Value;
        Assert.Equal(["alpha", "Zed"], list.Connections.Select(r => r.Connection.Name));
        var zed = list.Connections[1];
        Assert.Equal(("Server", true), (zed.MachineName, zed.AgentOnline));
        Assert.Equal((null, null), (list.Connections[0].MachineName, list.Connections[0].AgentOnline));
        Assert.Equal([Spare], list.Machines.Select(m => m.Id));
        Assert.True(list.HostsKnown);
    }

    [Fact]
    public async Task Without_the_hosts_the_list_still_shows_the_connections()
    {
        await Save(Rdp());
        _doors.HostsDown = true;
        var list = (await _book.ListAsync(A, default)).Value;
        Assert.Single(list.Connections);
        Assert.Empty(list.Machines);
        Assert.False(list.HostsKnown);
        // no right "hosts": the list of machines is not even asked
        _doors.Calls.Clear();
        await _book.ListAsync(A with { Scopes = [JulOsLink.Vault] }, default);
        Assert.DoesNotContain("hosts", _doors.Calls);
    }

    [Fact]
    public async Task The_list_has_no_secret_only_whether_one_is_stored()
    {
        var saved = await Save(new ConnectionInput(null, 0, "Box", "ssh", Address: "192.0.2.11", Password: "pw-hunter2-made-up", PrivateKey: "-----BEGIN PRIVATE KEY-----\nSECRETBODY\n-----END PRIVATE KEY-----", Passphrase: "phrase-made-up"));
        var list = (await _book.ListAsync(A, default)).Value;
        var row = list.Connections.Single();
        Assert.True(row.Connection.HasPassword && row.Connection.HasKey && row.Connection.HasSecret);
        var shown = JsonSerializer.Serialize(list) + JsonSerializer.Serialize((await _book.ReadAsync(A, saved.Id, default)).Value) + list + row;
        foreach (var secret in new[] { "pw-hunter2-made-up", "SECRETBODY", "phrase-made-up", "BEGIN PRIVATE KEY" }) Assert.DoesNotContain(secret, shown);
    }

    [Fact]
    public async Task Delete_removes_the_entry_and_a_missing_one_is_not_found()
    {
        var saved = await Save(Rdp());
        Assert.True((await _book.DeleteAsync(A, saved.Id, default)).Ok);
        Assert.Empty(_doors.Vault);
        Assert.Equal("connections.not_found", (await _book.DeleteAsync(A, saved.Id, default)).Error!.Code);
        Assert.Equal("connections.not_found", (await _book.ReadAsync(A, saved.Id, default)).Error!.Code);
    }

    [Fact]
    public async Task Only_50_connections_are_saved_and_other_entries_of_the_vault_do_not_count()
    {
        _doors.Vault["server.one"] = (1, new JsonObject());
        for (var i = 0; i < ConnectionRules.MaxPerPerson; i++) await Save(Rdp("c" + i));
        Assert.Equal("connections.full", (await _book.SaveAsync(A, Rdp(), default)).Error!.Code);
    }

    [Fact]
    public async Task A_wrong_input_never_reaches_JulOS_and_a_down_JulOS_is_an_error_with_a_code()
    {
        var bad = await _book.SaveAsync(A, Rdp() with { Port = 0 }, default);
        Assert.Equal("invalid", bad.Error!.Code);
        Assert.Empty(_doors.Calls);
        _doors.VaultDown = true;
        Assert.Equal("julos.unavailable", (await _book.ListAsync(A, default)).Error!.Code);
    }

    [Fact]
    public void Every_failure_of_a_door_has_a_code_with_a_text_in_both_languages()
    {
        var codes = Enum.GetValues<DoorFailure>().Where(f => f != DoorFailure.None).Select(f => DoorErrors.Of(f).Code)
            .Concat([DoorErrors.Unreadable().Code, JulOsLink.Missing, JulOsLink.NoVaultRight, "connections.full", "connections.trust_kind"]).Distinct().ToList();
        var texts = new[] { "de.txt", "en.txt" }.Select(f => File.ReadAllLines(Path.Combine(AppContext.BaseDirectory, "..", "..", "..", "..", "..", "src", "Remote", "Texts", f))).ToList();
        foreach (var code in codes)
            foreach (var file in texts) Assert.Contains(file, line => line.StartsWith("err." + code + " = ", StringComparison.Ordinal));
    }

    [Fact]
    public void Without_a_sub_or_a_connection_the_person_gets_julos_missing_and_without_the_right_vault_another_code()
    {
        Assert.Equal("julos.missing", JulOsLink.From(null, new AppConnection("https://julos.example.com", "https://julos.example.com", "k", ["vault"])).Error!.Code);
        Assert.Equal("julos.missing", JulOsLink.From("  ", new AppConnection("https://julos.example.com", "https://julos.example.com", "k", ["vault"])).Error!.Code);
        Assert.Equal("julos.missing", JulOsLink.From("sub-1", null).Error!.Code);
        Assert.Equal("julos.scope", JulOsLink.From("sub-1", new AppConnection("https://julos.example.com", "https://julos.example.com", "k", ["hosts"])).Error!.Code);
        var ok = JulOsLink.From("sub-1", new AppConnection("https://julos.example.com", "https://julos.example.com", "k", ["vault", "hosts"])).Value;
        Assert.Equal(("sub-1", true, false), (ok.Sub, ok.Has("hosts"), ok.Has("agent")));
    }

    [Fact]
    public void The_app_asks_the_hub_for_the_three_rights_of_JulOS()
    {
        Assert.Equal(["vault", "hosts", "agent"], RemoteHost.Options.HubScopes);
    }

    private const string ItemId = "0f8b6d2e-5c1a-4e7b-9a3d-123456789abc";

    [Fact]
    public async Task A_remembered_vault_item_is_one_added_field_and_an_entry_without_it_stays_valid()
    {
        var saved = await Save(Rdp());
        var key = $"conn.{saved.Id:D}";
        Assert.Null(_doors.Vault[key].Value["vaultItem"]);                       // nothing written until one is chosen
        Assert.Null((await _book.ReadAsync(A, saved.Id, default)).Value.Connection.VaultItem);

        Assert.True((await _book.RememberVaultItemAsync(A, saved.Id, ItemId.ToUpperInvariant(), default)).Ok);
        Assert.Equal(1, _doors.Vault[key].Value["v"]!.GetValue<int>());           // the schema version is unchanged
        Assert.Equal(ItemId, _doors.Vault[key].Value["vaultItem"]!.GetValue<string>());
        Assert.Equal(ItemId, (await _book.ReadAsync(A, saved.Id, default)).Value.Connection.VaultItem);
        Assert.Equal("hunter2-made-up", (await _book.OpenAsync(A, saved.Id, default)).Value.Secret.Password);   // the rest is untouched

        Assert.True((await _book.RememberVaultItemAsync(A, saved.Id, null, default)).Ok);                       // forgetting removes the field
        Assert.Null(_doors.Vault[key].Value["vaultItem"]);
    }

    [Theory]
    [InlineData("not-a-uuid")]
    [InlineData("0f8b6d2e5c1a4e7b9a3d123456789abc<script>")]
    [InlineData("../../etc")]
    public async Task Only_a_uuid_is_kept_as_the_item(string item)
    {
        var saved = await Save(Rdp());
        var result = await _book.RememberVaultItemAsync(A, saved.Id, item, default);
        Assert.False(result.Ok);
        Assert.Equal("connections.vault_item", result.Error!.Code);
        Assert.Null(_doors.Vault[$"conn.{saved.Id:D}"].Value["vaultItem"]);
    }

    [Fact]
    public async Task The_item_stays_through_a_save_of_the_form_and_goes_with_a_changed_target()
    {
        var saved = await Save(Rdp());
        await _book.RememberVaultItemAsync(A, saved.Id, ItemId, default);
        var version = (await _book.ReadAsync(A, saved.Id, default)).Value.Version;

        var renamed = await _book.SaveAsync(A, Rdp("Renamed") with { Id = saved.Id, Version = version, Password = null }, default);
        Assert.True(renamed.Ok, renamed.Error?.Code);
        Assert.Equal(ItemId, (await _book.ReadAsync(A, saved.Id, default)).Value.Connection.VaultItem);

        var moved = await _book.SaveAsync(A, Rdp("Renamed") with { Id = saved.Id, Version = renamed.Value.Version, Address = "192.0.2.99", Password = null }, default);
        Assert.True(moved.Ok, moved.Error?.Code);
        Assert.Null((await _book.ReadAsync(A, saved.Id, default)).Value.Connection.VaultItem);
    }

    [Fact]
    public async Task A_connection_that_is_not_there_is_not_found_and_nothing_is_written()
    {
        var result = await _book.RememberVaultItemAsync(A, Guid.NewGuid(), ItemId, default);
        Assert.False(result.Ok);
        Assert.DoesNotContain(_doors.Calls, c => c.StartsWith("put", StringComparison.Ordinal));
    }

    [Fact]
    public async Task The_session_menu_changes_only_its_fields_and_keeps_the_login()
    {
        var saved = await Save(Rdp());
        var done = await _book.ChangeSessionSettingsAsync(A, new SessionSettingsInput(saved.Id, Sound: false, Performance: true, Resolution: "1920x1080"), default);
        Assert.True(done.Ok, done.Error?.Code);
        var open = (await _book.OpenAsync(A, saved.Id, default)).Value;
        Assert.Equal((false, true, "1920x1080"), (open.Connection.Sound, open.Connection.Performance, open.Connection.Resolution));
        Assert.Equal(("Office PC", "192.0.2.10", "hunter2-made-up"), (open.Connection.Name, open.Connection.Address, open.Secret.Password));
        // a field that is not sent stays; a change that changes nothing writes nothing
        Assert.True((await _book.ChangeSessionSettingsAsync(A, new SessionSettingsInput(saved.Id, Sound: true), default)).Ok);
        var again = (await _book.OpenAsync(A, saved.Id, default)).Value.Connection;
        Assert.Equal((true, true, "1920x1080"), (again.Sound, again.Performance, again.Resolution));
    }

    [Fact]
    public async Task The_session_menu_refuses_a_setting_the_kind_does_not_have()
    {
        var terminal = await Save(new ConnectionInput(null, 0, "Box", "ssh", Address: "192.0.2.11"));
        Assert.Equal("connections.setting_kind", (await _book.ChangeSessionSettingsAsync(A, new SessionSettingsInput(terminal.Id, Sound: false), default)).Error!.Code);
        Assert.Equal("connections.setting_kind", (await _book.ChangeSessionSettingsAsync(A, new SessionSettingsInput(terminal.Id, Resolution: "1920x1080"), default)).Error!.Code);
        var screen = await Save(new ConnectionInput(null, 0, "Screen", "vnc", Address: "192.0.2.12"));
        Assert.True((await _book.ChangeSessionSettingsAsync(A, new SessionSettingsInput(screen.Id, Resolution: "1280x720"), default)).Ok);
        Assert.Equal("connections.setting_kind", (await _book.ChangeSessionSettingsAsync(A, new SessionSettingsInput(screen.Id, Performance: true), default)).Error!.Code);
        Assert.Equal("resolution", new SessionSettingsInput(screen.Id, Resolution: "10x10").Check()!.Fields!.Keys.Single());
    }
}
