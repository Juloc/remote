using System.Net;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Base.Data;
using Microsoft.Extensions.DependencyInjection;
using Remote.Sessions;

namespace Remote.Tests.Sessions;

/// <summary>
/// A person's own keys on the server (docs/DECISIONS.md 35), over their real addresses and the real database (BASE_TEST_DB). What protects: a person reads and writes only their own, a stale version writes nothing and answers what is there, anything that
/// is not key rows or is too large is refused, a deleted person takes the row along, and without the permission nothing is told.
/// </summary>
public sealed class KeyRowsTests
{
    private const string Url = "/api/remote/key-rows";

    private static JsonArray Rows(string text) => new(
        new JsonObject { ["id"] = "keys", ["fixed"] = false, ["items"] = new JsonArray(new JsonObject { ["label"] = "Hi", ["type"] = "text", ["value"] = text, ["scope"] = "terminal" }) },
        new JsonObject { ["id"] = "bar", ["fixed"] = true, ["items"] = new JsonArray() });

    private static Task<HttpResponseMessage> Post(AppKit kit, string token, long version, JsonNode? value)
    {
        var request = kit.Get(Url, token);
        request.Method = HttpMethod.Post;
        request.Headers.Add("X-Base", "1");
        request.Headers.Add("Origin", "http://localhost");
        request.Content = new StringContent(new JsonObject { ["version"] = version, ["value"] = value?.DeepClone() }.ToJsonString(), Encoding.UTF8, "application/json");
        return kit.Client.SendAsync(request);
    }

    private static async Task<JsonElement> Body(HttpResponseMessage response)
    {
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        return JsonDocument.Parse(await response.Content.ReadAsStringAsync()).RootElement.Clone();
    }

    private static async Task<JsonElement> Read(AppKit kit, string token) => await Body(await kit.Client.SendAsync(kit.Get(Url, token)));

    private static string TextOf(JsonElement reply) => reply.GetProperty("value")[0].GetProperty("items")[0].GetProperty("value").GetString()!;

    [Fact]
    public async Task A_person_reads_and_writes_only_their_own_keys()
    {
        await using var kit = await AppKit.StartAsync();
        var (alice, bob) = (await kit.AddPersonAsync("Alice", "member"), await kit.AddPersonAsync("Bob", "admin"));
        var none = await Read(kit, alice.Token);
        Assert.Equal((0, alice.Id), (none.GetProperty("version").GetInt64(), none.GetProperty("person").GetGuid()));
        Assert.False(none.TryGetProperty("value", out _));

        Assert.Equal(1, (await Body(await Post(kit, alice.Token, 0, Rows("from alice")))).GetProperty("version").GetInt64());
        Assert.Equal("from alice", TextOf(await Read(kit, alice.Token)));
        Assert.Equal(0, (await Read(kit, bob.Token)).GetProperty("version").GetInt64());

        // a version of somebody else's row means nothing for one's own
        var foreign = await Body(await Post(kit, bob.Token, 1, Rows("from bob")));
        Assert.True(foreign.GetProperty("conflict").GetBoolean());
        Assert.False(foreign.TryGetProperty("value", out _));
        Assert.Equal(1, (await Body(await Post(kit, bob.Token, 0, Rows("from bob")))).GetProperty("version").GetInt64());
        Assert.Equal("from alice", TextOf(await Read(kit, alice.Token)));
    }

    [Fact]
    public async Task A_stale_version_writes_nothing_and_answers_what_is_there()
    {
        await using var kit = await AppKit.StartAsync();
        var person = await kit.AddPersonAsync("Alice", "member");
        await Body(await Post(kit, person.Token, 0, Rows("one")));
        Assert.Equal(2, (await Body(await Post(kit, person.Token, 1, Rows("two")))).GetProperty("version").GetInt64());
        foreach (var stale in new long[] { 0, 1, 7 })
        {
            var reply = await Body(await Post(kit, person.Token, stale, Rows("late")));
            Assert.Equal((true, 2L, "two"), (reply.GetProperty("conflict").GetBoolean(), reply.GetProperty("version").GetInt64(), TextOf(reply)));
        }
        Assert.Equal("two", TextOf(await Read(kit, person.Token)));
    }

    [Fact]
    public void Anything_that_is_not_key_rows_or_is_too_large_is_refused()
    {
        static string? Code(string json) => KeyRowsRules.Check(JsonDocument.Parse(json).RootElement)?.Code;
        static string With(Action<JsonArray> change) { var rows = Rows("x"); change(rows); return rows.ToJsonString(); }
        static JsonObject Key(JsonArray rows) => (JsonObject)rows[0]!["items"]![0]!;

        Assert.Null(Code(Rows("x").ToJsonString()));
        string[] wrong =
        [
            "{}", "\"rows\"", "[]", "[1]",
            With(r => r.RemoveAt(0)), With(r => r.RemoveAt(1)),
            With(r => r[0]!["id"] = "bar"), With(r => r[0]!["more"] = 1), With(r => r[0]!.AsObject().Remove("items")),
            With(r => Key(r)["type"] = "shell"), With(r => Key(r)["extra"] = "x"), With(r => Key(r).Remove("label")), With(r => Key(r)["value"] = 5),
            With(r => Key(r)["label"] = new string('l', KeyRowsRules.MaxLabel + 1)), With(r => Key(r)["value"] = new string('v', KeyRowsRules.MaxValue + 1)), With(r => Key(r)["value"] = "a\0b"),
            With(r => Key(r)["value"] = "a").Replace("\"a\"", "\"\\ud800\""),
            With(r => { for (var i = 0; i < KeyRowsRules.MaxRows; i++) r.Add(new JsonObject { ["id"] = "r" + i, ["items"] = new JsonArray() }); }),
            With(r => { for (var i = 0; i < KeyRowsRules.MaxKeys; i++) r[0]!["items"]!.AsArray().Add(Key(r).DeepClone()); }),
        ];
        foreach (var json in wrong) Assert.Equal("keyrows.invalid", Code(json));

        var large = With(r => { for (var i = 0; i < 100; i++) { var k = Key(r).DeepClone(); k["value"] = new string('v', KeyRowsRules.MaxValue); r[0]!["items"]!.AsArray().Add(k); } });
        Assert.Equal("keyrows.too_large", Code(large));
    }

    [Fact]
    public async Task A_refused_save_writes_nothing_and_a_deleted_person_takes_the_keys_along()
    {
        await using var kit = await AppKit.StartAsync();
        var person = await kit.AddPersonAsync("Alice", "member");
        var refused = await Post(kit, person.Token, 0, new JsonArray());
        Assert.Equal(HttpStatusCode.BadRequest, refused.StatusCode);
        Assert.Contains("keyrows.invalid", await refused.Content.ReadAsStringAsync());
        Assert.Equal(0, (await Read(kit, person.Token)).GetProperty("version").GetInt64());

        await Body(await Post(kit, person.Token, 0, Rows("kept")));
        var db = kit.App.Services.GetRequiredService<DataSources>();
        await db.Write.ScalarAsync<int?>("delete from users where id = $1 returning 1", default, person.Id);
        Assert.Equal(0L, await db.Read.ScalarAsync<long>("select count(*) from key_rows", default));
    }

    [Fact]
    public async Task Without_the_permission_or_a_session_nothing_is_read_or_written()
    {
        await using var kit = await AppKit.StartAsync();
        var person = await kit.AddPersonAsync("Guest", "no-such-role");
        Assert.Equal(HttpStatusCode.Forbidden, (await kit.Client.SendAsync(kit.Get(Url, person.Token))).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await Post(kit, person.Token, 0, Rows("x"))).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await kit.Client.SendAsync(kit.Get(Url, "no-such-session"))).StatusCode);
    }
}
