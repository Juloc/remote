using System.Net;
using Base.Accounts;
using Base.Core;
using Base.Data;
using Microsoft.Extensions.DependencyInjection;
using Remote.Connections;
using Remote.Integrations.JulOs;

namespace Remote.Tests.Connections;

/// <summary>
/// Remote on its own (docs/DECISIONS.md 33): the connections in the app's own table, against the real database (BASE_TEST_DB). What protects: the whole entry is sealed, it opens only for its person and its row, another person finds nothing, a stale
/// version is a conflict, JulOS is never called without a connection to it, and with JulOS both are shown and each change goes to where the connection is.
/// </summary>
public sealed class OwnConnectionsTests
{
    private const string Password = "made-up-secret-pw", Address = "192.0.2.77";

    private static ConnectionInput Pc(string name = "Office PC") => new(null, 0, name, "rdp", Address: Address, User: "alice", Password: Password);

    private static ConnectionBook Book(AppKit kit) => kit.App.Services.GetRequiredService<ConnectionBook>();

    private static Task<AppKit> Start(FakeDoors doors) => AppKit.StartAsync(configure: b => b.Services.AddSingleton<IJulOsDoors>(doors));

    [Fact]
    public async Task Without_JulOS_a_person_gets_their_own_store_and_JulOS_is_never_called()
    {
        var doors = new FakeDoors();
        await using var kit = await Start(doors);
        var person = await kit.AddPersonAsync("Test Member", "member");
        var access = (await kit.App.Services.GetRequiredService<IJulOsLink>().OpenAsync(person.Id, default)).Value;
        Assert.True(access.IsOwn);
        Assert.Null(access.Problem);

        var saved = (await Book(kit).SaveAsync(access, Pc(), default)).Value;
        Assert.Equal(1, saved.Version);
        var list = (await Book(kit).ListAsync(access, default)).Value;
        Assert.Equal("Office PC", Assert.Single(list.Connections).Connection.Name);
        Assert.True(list.HostsKnown);
        Assert.Null(list.JulOsProblem);
        Assert.Equal(Password, (await Book(kit).OpenAsync(access, saved.Id, default)).Value.Secret.Password);
        Assert.Equal(Address, (await Book(kit).AddressOfAsync(access, list.Connections[0].Connection, default)).Value);
        Assert.Empty(doors.Calls);
    }

    [Fact]
    public async Task The_table_holds_nothing_readable_and_a_row_opens_only_for_its_person_and_its_id()
    {
        await using var kit = await Start(new FakeDoors());
        var (alice, bob) = ((await kit.AddPersonAsync("Alice", "member")).Id, (await kit.AddPersonAsync("Bob", "member")).Id);
        var id = (await Book(kit).SaveAsync(JulOsAccess.Own(alice), Pc(), default)).Value.Id;
        var db = kit.App.Services.GetRequiredService<DataSources>();
        var stored = await db.Read.ScalarAsync<string>("select sealed from own_connections where user_id = $1", default, alice);
        foreach (var plain in new[] { Password, Address, "alice", "Office PC", "rdp" }) Assert.DoesNotContain(plain, stored);
        var bytes = System.Text.Encoding.Latin1.GetString(Convert.FromBase64String(stored!));
        foreach (var plain in new[] { Password, Address, "Office PC" }) Assert.DoesNotContain(plain, bytes);

        // the row given to another person in the database, and the value put into another row: neither opens, both count as unreadable
        await db.Write.ScalarAsync<int?>("insert into own_connections (user_id, id, sealed) values ($1, $2, $3) returning 1", default, bob, id, stored);
        var bobs = (await Book(kit).ListAsync(JulOsAccess.Own(bob), default)).Value;
        Assert.Equal((0, 1), (bobs.Connections.Count, bobs.Unreadable));
        Assert.False((await Book(kit).OpenAsync(JulOsAccess.Own(bob), id, default)).Ok);
        await db.Write.ScalarAsync<int?>("insert into own_connections (user_id, id, sealed) values ($1, $2, $3) returning 1", default, alice, Ids.New(), stored);
        var alices = (await Book(kit).ListAsync(JulOsAccess.Own(alice), default)).Value;
        Assert.Equal((1, 1), (alices.Connections.Count, alices.Unreadable));
    }

    [Fact]
    public async Task Another_person_finds_changes_and_deletes_nothing()
    {
        await using var kit = await Start(new FakeDoors());
        var (alice, bob) = (JulOsAccess.Own((await kit.AddPersonAsync("Alice", "member")).Id), JulOsAccess.Own((await kit.AddPersonAsync("Bob", "admin")).Id));
        var saved = (await Book(kit).SaveAsync(alice, Pc(), default)).Value;
        Assert.Empty((await Book(kit).ListAsync(bob, default)).Value.Connections);
        Assert.Equal("connections.not_found", (await Book(kit).ReadAsync(bob, saved.Id, default)).Error!.Code);
        Assert.Equal("connections.not_found", (await Book(kit).OpenAsync(bob, saved.Id, default)).Error!.Code);
        Assert.Equal("connections.not_found", (await Book(kit).SaveAsync(bob, Pc("Mine now") with { Id = saved.Id, Version = 1 }, default)).Error!.Code);
        Assert.Equal("connections.not_found", (await Book(kit).DeleteAsync(bob, saved.Id, default)).Error!.Code);
        Assert.Equal("Office PC", (await Book(kit).ReadAsync(alice, saved.Id, default)).Value.Connection.Name);
    }

    [Fact]
    public async Task A_change_needs_the_version_that_was_read_and_a_deleted_person_takes_the_connections_along()
    {
        await using var kit = await Start(new FakeDoors());
        var person = await kit.AddPersonAsync("Alice", "member");
        var access = JulOsAccess.Own(person.Id);
        var saved = (await Book(kit).SaveAsync(access, Pc(), default)).Value;
        var change = Pc("Renamed") with { Id = saved.Id, Version = 1, Password = null };
        Assert.Equal(2, (await Book(kit).SaveAsync(access, change, default)).Value.Version);
        Assert.Equal("connections.conflict", (await Book(kit).SaveAsync(access, change with { Name = "Late" }, default)).Error!.Code);
        Assert.Equal(Password, (await Book(kit).OpenAsync(access, saved.Id, default)).Value.Secret.Password);       // not typed again: kept
        var own = kit.App.Services.GetRequiredService<OwnConnections>();
        Assert.Equal((DoorFailure.Conflict, 2L), await own.PutAsync(person.Id, saved.Id, new System.Text.Json.Nodes.JsonObject(), 1, default) is var r ? (r.Failure, r.CurrentVersion!.Value) : default);
        Assert.Equal(DoorFailure.Conflict, (await own.PutAsync(person.Id, saved.Id, new System.Text.Json.Nodes.JsonObject(), 0, default)).Failure);        // an id is made once
        Assert.Equal(DoorFailure.TooLarge, (await own.PutAsync(person.Id, Ids.New(), System.Text.Json.Nodes.JsonValue.Create(new string('x', OwnConnections.MaxBytes)), 0, default)).Failure);

        var db = kit.App.Services.GetRequiredService<DataSources>();
        await db.Write.ScalarAsync<int?>("delete from users where id = $1 returning 1", default, person.Id);
        Assert.Equal(0L, await db.Read.ScalarAsync<long>("select count(*) from own_connections", default));
    }

    [Fact]
    public async Task With_JulOS_both_are_shown_new_ones_go_there_and_a_change_goes_where_the_connection_is()
    {
        var doors = new FakeDoors();
        await using var kit = await Start(doors);
        var id = (await kit.AddPersonAsync("Alice", "member")).Id;
        var own = (await Book(kit).SaveAsync(JulOsAccess.Own(id), Pc("At home"), default)).Value;
        var access = FakeDoors.Access with { UserId = id };
        var there = (await Book(kit).SaveAsync(access, Pc("In JulOS"), default)).Value;
        Assert.Equal($"conn.{there.Id:D}", Assert.Single(doors.Vault).Key);
        var list = (await Book(kit).ListAsync(access, default)).Value;
        Assert.Equal(["At home", "In JulOS"], list.Connections.Select(c => c.Connection.Name).Order());

        Assert.True((await Book(kit).SaveAsync(access, Pc("At home 2") with { Id = own.Id, Version = 1 }, default)).Ok);
        Assert.True((await Book(kit).SaveAsync(access, Pc("In JulOS 2") with { Id = there.Id, Version = 1 }, default)).Ok);
        Assert.Single(doors.Vault);
        Assert.Equal("In JulOS 2", doors.Vault[$"conn.{there.Id:D}"].Value["name"]!.GetValue<string>());
        Assert.Equal("At home 2", Assert.Single((await Book(kit).ListAsync(JulOsAccess.Own(id), default)).Value.Connections).Connection.Name);
        // another person with the same JulOS answer has no own ones
        Assert.DoesNotContain((await Book(kit).ListAsync(FakeDoors.Access with { UserId = Ids.New() }, default)).Value.Connections, c => c.Connection.Id == own.Id);

        Assert.True((await Book(kit).DeleteAsync(access, there.Id, default)).Ok);
        Assert.Empty(doors.Vault);
        Assert.True((await Book(kit).DeleteAsync(access, own.Id, default)).Ok);
        Assert.Empty((await Book(kit).ListAsync(access, default)).Value.Connections);
    }

    [Fact]
    public async Task When_JulOS_does_not_answer_the_own_ones_stay_with_the_reason_and_without_any_it_is_the_answer()
    {
        var doors = new FakeDoors { VaultDown = true };
        await using var kit = await Start(doors);
        var id = (await kit.AddPersonAsync("Alice", "member")).Id;
        var access = FakeDoors.Access with { UserId = id };
        Assert.Equal("julos.unavailable", (await Book(kit).ListAsync(access, default)).Error!.Code);
        await Book(kit).SaveAsync(JulOsAccess.Own(id), Pc(), default);
        var list = (await Book(kit).ListAsync(access, default)).Value;
        Assert.Single(list.Connections);
        Assert.Equal("julos.unavailable", list.JulOsProblem);
    }

    [Fact]
    public async Task A_person_JulOS_knows_whose_hub_is_gone_keeps_the_own_store_and_is_told_what_is_missing()
    {
        await using var kit = await Start(new FakeDoors());
        var id = (await kit.AddPersonAsync("Alice", "member")).Id;
        await kit.App.Services.GetRequiredService<DataSources>().Write.ScalarAsync<int?>("update users set hub_sub = 'sub-1' where id = $1 returning 1", default, id);
        var access = (await kit.App.Services.GetRequiredService<IJulOsLink>().OpenAsync(id, default)).Value;
        Assert.Equal((true, "julos.missing"), (access.IsOwn, access.Problem));
        Assert.Equal("julos.missing", (await Book(kit).ListAsync(access, default)).Value.JulOsProblem);
    }

    [Fact]
    public async Task The_pages_work_without_JulOS_within_their_budget_and_never_show_a_secret()
    {
        await using var kit = await Start(new FakeDoors());
        var person = await kit.AddPersonAsync("Test Member", "member");
        var empty = await Page(kit, "/connections", person.Token);
        Assert.Contains("href=\"/connections/new\"", empty);
        Assert.DoesNotContain("/settings/connect", empty);
        Assert.DoesNotContain("JulOS", empty);
        var form = await Page(kit, "/connections/new", person.Token);
        Assert.Contains("name=\"address\"", form);
        Assert.DoesNotContain("name=\"host\"", form);
        Assert.DoesNotContain("JulOS", form);

        Guid last = default;
        for (var i = 0; i < ConnectionRules.MaxPerPerson; i++) last = (await Book(kit).SaveAsync(JulOsAccess.Own(person.Id), Pc("PC " + i), default)).Value.Id;
        Assert.Equal("connections.full", (await Book(kit).SaveAsync(JulOsAccess.Own(person.Id), Pc("One more"), default)).Error!.Code);
        Assert.DoesNotContain("Mit eigener Adresse", await Page(kit, "/connections", person.Token));        // a heading that only means something beside machines
        foreach (var url in new[] { "/connections", $"/connections/{last}", $"/session/{last}" })
        {
            var html = await Page(kit, url, person.Token);
            Assert.DoesNotContain(Password, html);
        }
    }

    /// <summary>The page, answered 200 and inside the trips and the size it declares (a full list of 50 is still one read).</summary>
    private static async Task<string> Page(AppKit kit, string url, string token)
    {
        var response = await kit.Client.SendAsync(kit.Get(url, token));
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        if (!url.StartsWith("/session/", StringComparison.Ordinal))
        {
            var (counts, budget) = (response.Headers.GetValues("X-Base-Counts").Single(), response.Headers.GetValues("X-Base-Budget").Single());
            Assert.True(Number(counts, "trips") <= Number(budget, "trips"), $"{url}: {counts}, budget {budget}");
            Assert.True(Number(counts, "bytes") <= Number(budget, "kb") * 1000, $"{url}: {counts}, budget {budget}");
        }
        return await response.Content.ReadAsStringAsync();
    }

    private static int Number(string text, string name) => int.Parse(System.Text.RegularExpressions.Regex.Match(text, name + @"=(\d+)").Groups[1].Value, System.Globalization.CultureInfo.InvariantCulture);
}
