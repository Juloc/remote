using System.Net;
using System.Text;
using System.Text.Json.Nodes;
using Base.Data;
using Base.Service;
using Microsoft.Extensions.DependencyInjection;
using Remote.Connections;
using Remote.Integrations.JulOs;

namespace Remote.Tests.Connections;

/// <summary>The start page (the last machine large with its picture) and the pictures behind it: what is kept, who gets it, and that it goes with the connection or with the switch. Needs the test database (BASE_TEST_DB).</summary>
public sealed class StartTests
{
    // the smallest bytes that pass as each type: the server only looks at the first ones, it never decodes a picture
    private static readonly byte[] Webp = [.. "RIFF"u8.ToArray(), 4, 0, 0, 0, .. "WEBPVP8 "u8.ToArray(), 1, 2, 3];
    private static readonly byte[] Jpeg = [0xFF, 0xD8, 0xFF, 0xE0, 1, 2, 3];

    private static Task<HttpResponseMessage> Post(AppKit kit, string token, string url, JsonNode body)
    {
        var request = kit.Get(url, token);
        request.Method = HttpMethod.Post;
        request.Headers.Add("X-Base", "1");
        request.Headers.Add("Origin", "http://localhost");
        request.Content = new StringContent(body.ToJsonString(), Encoding.UTF8, "application/json");
        return kit.Client.SendAsync(request);
    }

    private static Task<HttpResponseMessage> Save(AppKit kit, string token, Guid connection, byte[] bytes) =>
        Post(kit, token, "/api/remote/picture", new JsonObject { ["connection"] = connection.ToString(), ["data"] = Convert.ToBase64String(bytes) });

    private static async Task<string> Text(AppKit kit, string url, string token) => await (await kit.Client.SendAsync(kit.Get(url, token))).Content.ReadAsStringAsync();

    private static async Task<Guid> Add(AppKit kit, Guid person, string name) =>
        (await kit.App.Services.GetRequiredService<ConnectionBook>().SaveAsync(JulOsAccess.Own(person), new ConnectionInput(null, 0, name, "rdp", Address: "192.0.2.10", User: "alice", Password: "made-up-secret-pw"), default)).Value.Id;

    [Fact]
    public async Task The_start_shows_a_tile_per_machine_with_its_picture_and_the_picture_goes_with_the_connection()
    {
        await using var kit = await AppKit.StartAsync();
        var person = await kit.AddPersonAsync("Test Member", "member");
        var other = await kit.AddPersonAsync("Other Member", "member");
        var id = await Add(kit, person.Id, "Office PC");

        var start = await Text(kit, "/connections", person.Token);
        Assert.Contains("st-big", start);
        Assert.Contains($"href=\"/session/{id}\"", start);
        Assert.Contains("/connections/new?start=1", start);
        Assert.DoesNotContain("/api/remote/picture/", start);
        Assert.Contains("name=\"address\"", await Text(kit, "/connections/new?start=1", person.Token));

        Assert.Equal(HttpStatusCode.OK, (await Save(kit, person.Token, id, Webp)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await Save(kit, person.Token, id, Jpeg)).StatusCode);        // the newer one replaces it
        Assert.Contains($"/api/remote/picture/{id}?v=", await Text(kit, "/connections", person.Token));
        var picture = await kit.Client.SendAsync(kit.Get($"/api/remote/picture/{id}", person.Token));
        Assert.Equal("image/jpeg", picture.Content.Headers.ContentType?.MediaType);
        Assert.Equal(Jpeg, await picture.Content.ReadAsByteArrayAsync());
        Assert.Equal(HttpStatusCode.NotFound, (await kit.Client.SendAsync(kit.Get($"/api/remote/picture/{id}", other.Token))).StatusCode);

        // sealed in the database, not the bytes
        var data = kit.App.Services.GetRequiredService<DataSources>();
        var stored = await data.Read.QueryAsync("select body from last_pictures", r => r.GetString(0), default);
        Assert.Single(stored);
        Assert.DoesNotContain(Convert.ToBase64String(Jpeg), stored[0]);

        // not a picture, or too large
        Assert.NotEqual(HttpStatusCode.OK, (await Save(kit, person.Token, id, "<svg/>"u8.ToArray())).StatusCode);
        Assert.NotEqual(HttpStatusCode.OK, (await Save(kit, person.Token, id, [.. Jpeg, .. new byte[LastPictures.MaxBytes]])).StatusCode);

        var tiles = JsonNode.Parse(await Text(kit, "/api/remote/machines", person.Token))!["machines"]!.AsArray();
        Assert.Equal("Office PC", (string)tiles.Single()!["name"]!);
        Assert.DoesNotContain("192.0.2.10", tiles.ToJsonString());

        var delete = await kit.App.Services.GetRequiredService<ConnectionBook>().DeleteAsync(JulOsAccess.Own(person.Id), id, default);
        Assert.True(delete.Ok);
    }

    [Fact]
    public async Task Switched_off_keeps_no_picture_and_deletes_the_ones_there_were()
    {
        await using var kit = await AppKit.StartAsync();
        var person = await kit.AddPersonAsync("Test Member", "member");
        var id = await Add(kit, person.Id, "Office PC");
        await Save(kit, person.Token, id, Webp);
        var data = kit.App.Services.GetRequiredService<DataSources>();

        var page = await Text(kit, "/settings/pictures", person.Token);
        var form = System.Text.RegularExpressions.Regex.Matches(page, "name=\"(_[a-z]+|token)\" value=\"([^\"]*)\"").DistinctBy(m => m.Groups[1].Value).ToDictionary(m => m.Groups[1].Value, m => m.Groups[2].Value);
        var request = kit.Get("/settings/pictures", person.Token);
        request.Method = HttpMethod.Post;
        request.Headers.Add("Origin", "http://localhost");
        request.Content = new FormUrlEncodedContent(form);
        var answer = await kit.Client.SendAsync(request);
        Assert.True((int)answer.StatusCode < 400, await answer.Content.ReadAsStringAsync());

        Assert.Empty(await data.Read.QueryAsync("select 1 from last_pictures", r => r.GetInt32(0), default));
        var told = await (await Save(kit, person.Token, id, Webp)).Content.ReadAsStringAsync();
        Assert.Contains("\"kept\":false", told);
    }
}
