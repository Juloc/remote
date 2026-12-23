using System.Net;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Base.Data;
using Microsoft.Extensions.DependencyInjection;

namespace Remote.Tests.Sessions;

/// <summary>
/// The pinned programs of the bar, over their real address and the real database (BASE_TEST_DB). What protects: pins are per person and connection, the list is at most 20 ids the launch door would take,
/// and a deleted person takes the rows along.
/// </summary>
public sealed class ProgramPinTests
{
    private const string Url = "/api/remote/program-pins";

    private static Task<HttpResponseMessage> Save(AppKit kit, string token, Guid connection, params string[] programs)
    {
        var request = kit.Get(Url, token);
        request.Method = HttpMethod.Post;
        request.Headers.Add("X-Base", "1");
        request.Headers.Add("Origin", "http://localhost");
        var body = new JsonObject { ["connection"] = connection.ToString(), ["programs"] = new JsonArray([.. programs.Select(p => (JsonNode)p)]) };
        request.Content = new StringContent(body.ToJsonString(), Encoding.UTF8, "application/json");
        return kit.Client.SendAsync(request);
    }

    private static async Task<string[]> List(AppKit kit, string token, Guid connection)
    {
        var response = await kit.Client.SendAsync(kit.Get($"{Url}?connection={connection}", token));
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var programs = JsonDocument.Parse(await response.Content.ReadAsStringAsync()).RootElement.GetProperty("programs");
        return [.. programs.EnumerateArray().Select(p => p.GetString()!)];
    }

    [Fact]
    public async Task Pins_are_kept_in_order_per_person_and_connection()
    {
        await using var kit = await AppKit.StartAsync();
        var (alice, bob) = (await kit.AddPersonAsync("Alice", "member"), await kit.AddPersonAsync("Bob", "admin"));
        var (one, two) = (Guid.NewGuid(), Guid.NewGuid());

        Assert.True((await Save(kit, alice.Token, one, "a.desktop", "b.desktop")).IsSuccessStatusCode);
        Assert.True((await Save(kit, alice.Token, two, "c.desktop")).IsSuccessStatusCode);
        Assert.True((await Save(kit, alice.Token, one, "b.desktop", "a.desktop")).IsSuccessStatusCode);

        Assert.Equal(["b.desktop", "a.desktop"], await List(kit, alice.Token, one));
        Assert.Equal(["c.desktop"], await List(kit, alice.Token, two));
        Assert.Empty(await List(kit, bob.Token, one));
        Assert.True((await Save(kit, bob.Token, one)).IsSuccessStatusCode);          // Bob empties his own list, not Alice's
        Assert.Equal(2, (await List(kit, alice.Token, one)).Length);
    }

    [Fact]
    public async Task The_list_is_checked_and_goes_with_the_person()
    {
        await using var kit = await AppKit.StartAsync();
        var alice = await kit.AddPersonAsync("Alice", "member");
        var connection = Guid.NewGuid();
        var twentyOne = Enumerable.Range(0, 21).Select(i => $"p{i}.desktop").ToArray();

        foreach (var bad in new[] { twentyOne, ["a", "a"], [""], ["line\nbreak"], [new string('x', 201)] })
            Assert.Equal(HttpStatusCode.BadRequest, (await Save(kit, alice.Token, connection, bad)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Save(kit, alice.Token, Guid.Empty, "a")).StatusCode);
        Assert.True((await Save(kit, alice.Token, connection, twentyOne[..20])).IsSuccessStatusCode);

        var db = kit.App.Services.GetRequiredService<DataSources>();
        await db.Write.ScalarAsync<int?>("delete from users where id = $1 returning 1", default, alice.Id);
        Assert.Equal(0L, await db.Read.ScalarAsync<long>("select count(*) from program_pins", default));
    }
}
