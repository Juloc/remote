using System.Net;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Base.Data;
using Microsoft.Extensions.DependencyInjection;

namespace Remote.Tests.Sessions;

/// <summary>
/// The pinned texts (docs/DECISIONS.md 39), over their real addresses and the real database (BASE_TEST_DB). What protects: another person's pin is not read, changed or removed, the limits hold, the stored body does not hold the text,
/// a deleted person takes the rows along, and without the permission nothing is told.
/// </summary>
public sealed class PinTests
{
    private const string Url = "/api/remote/pins";

    private static Task<HttpResponseMessage> Post(AppKit kit, string token, string url, JsonNode body)
    {
        var request = kit.Get(url, token);
        request.Method = HttpMethod.Post;
        request.Headers.Add("X-Base", "1");
        request.Headers.Add("Origin", "http://localhost");
        request.Content = new StringContent(body.ToJsonString(), Encoding.UTF8, "application/json");
        return kit.Client.SendAsync(request);
    }

    private static Task<HttpResponseMessage> Add(AppKit kit, string token, string text) => Post(kit, token, Url, new JsonObject { ["text"] = text });

    private static Task<HttpResponseMessage> Remove(AppKit kit, string token, Guid id) => Post(kit, token, Url + "/remove", new JsonObject { ["id"] = id.ToString() });

    private static Task<HttpResponseMessage> Order(AppKit kit, string token, params Guid[] ids) =>
        Post(kit, token, Url + "/order", new JsonObject { ["ids"] = new JsonArray([.. ids.Select(i => (JsonNode)i.ToString())]) });

    private static async Task<Guid> Added(AppKit kit, string token, string text)
    {
        var response = await Add(kit, token, text);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        return JsonDocument.Parse(await response.Content.ReadAsStringAsync()).RootElement.GetProperty("id").GetGuid();
    }

    private static async Task<(Guid Id, string? Text)[]> List(AppKit kit, string token)
    {
        var response = await kit.Client.SendAsync(kit.Get(Url, token));
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var items = JsonDocument.Parse(await response.Content.ReadAsStringAsync()).RootElement.GetProperty("items");
        return [.. items.EnumerateArray().Select(i => (i.GetProperty("id").GetGuid(), i.TryGetProperty("text", out var t) ? t.GetString() : null))];
    }

    private static async Task Refused(HttpResponseMessage response, HttpStatusCode status, string code)
    {
        Assert.Equal(status, response.StatusCode);
        Assert.Contains(code, await response.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task A_person_reads_changes_and_removes_only_their_own_pins()
    {
        await using var kit = await AppKit.StartAsync();
        var (alice, bob) = (await kit.AddPersonAsync("Alice", "member"), await kit.AddPersonAsync("Bob", "admin"));
        var first = await Added(kit, alice.Token, "docker ps");
        var second = await Added(kit, alice.Token, "line one\n\tline two");
        Assert.Empty(await List(kit, bob.Token));

        await Refused(await Remove(kit, bob.Token, first), HttpStatusCode.NotFound, "pins.not_found");
        await Refused(await Order(kit, bob.Token, second, first), HttpStatusCode.Conflict, "pins.changed");
        Assert.Equal([(first, "docker ps"), (second, "line one\n\tline two")], await List(kit, alice.Token));

        Assert.True((await Order(kit, alice.Token, second, first)).IsSuccessStatusCode);
        Assert.Equal([second, first], (await List(kit, alice.Token)).Select(p => p.Id));
        await Refused(await Order(kit, alice.Token, second), HttpStatusCode.Conflict, "pins.changed");
        await Refused(await Order(kit, alice.Token, second, second), HttpStatusCode.BadRequest, "invalid");

        Assert.True((await Remove(kit, alice.Token, second)).IsSuccessStatusCode);
        Assert.Equal([first], (await List(kit, alice.Token)).Select(p => p.Id));
    }

    [Fact]
    public async Task The_stored_body_does_not_hold_the_text_opens_only_for_its_owner_and_goes_with_the_person()
    {
        await using var kit = await AppKit.StartAsync();
        var (alice, bob) = (await kit.AddPersonAsync("Alice", "member"), await kit.AddPersonAsync("Bob", "member"));
        var id = await Added(kit, alice.Token, "made-up-private-command");
        var db = kit.App.Services.GetRequiredService<DataSources>();
        var body = await db.Read.ScalarAsync<string>("select body from clip_pins where id = $1", default, id);
        Assert.DoesNotContain("made-up", body);
        Assert.DoesNotContain(Convert.ToBase64String(Encoding.UTF8.GetBytes("made-up-private")), body);

        // a row given to another person in the database does not open for them
        await db.Write.ScalarAsync<int?>("update clip_pins set user_id = $2 where id = $1 returning 1", default, id, bob.Id);
        Assert.Equal([(id, null)], await List(kit, bob.Token));

        await db.Write.ScalarAsync<int?>("delete from users where id = $1 returning 1", default, bob.Id);
        Assert.Equal(0L, await db.Read.ScalarAsync<long>("select count(*) from clip_pins", default));
    }

    [Fact]
    public async Task At_most_a_hundred_pins_of_at_most_8_KiB()
    {
        await using var kit = await AppKit.StartAsync();
        var person = await kit.AddPersonAsync("Alice", "member");
        await Refused(await Add(kit, person.Token, "   "), HttpStatusCode.BadRequest, "required");
        await Refused(await Add(kit, person.Token, new string('x', 8 * 1024 + 1)), HttpStatusCode.BadRequest, "too_long");
        await Refused(await Add(kit, person.Token, new string('ä', 4 * 1024 + 1)), HttpStatusCode.BadRequest, "too_long");
        await Refused(await Add(kit, person.Token, "a\u001bb"), HttpStatusCode.BadRequest, "invalid");
        Assert.Empty(await List(kit, person.Token));

        await Added(kit, person.Token, new string('x', 8 * 1024));
        for (var i = 1; i < 100; i++) await Added(kit, person.Token, "pin " + i);
        await Refused(await Add(kit, person.Token, "one too many"), HttpStatusCode.Conflict, "pins.full");
        Assert.Equal(100, (await List(kit, person.Token)).Length);
    }

    [Fact]
    public async Task Without_the_permission_or_a_session_nothing_is_read_or_written()
    {
        await using var kit = await AppKit.StartAsync();
        var person = await kit.AddPersonAsync("Guest", "no-such-role");
        Assert.Equal(HttpStatusCode.Forbidden, (await kit.Client.SendAsync(kit.Get(Url, person.Token))).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await Add(kit, person.Token, "x")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await kit.Client.SendAsync(kit.Get(Url, "no-such-session"))).StatusCode);
    }
}
