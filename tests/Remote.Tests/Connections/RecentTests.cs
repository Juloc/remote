using System.Net;
using System.Text;
using Base.Data;
using Microsoft.Extensions.DependencyInjection;
using Remote.Connections;
using Remote.Integrations.JulOs;

namespace Remote.Tests.Connections;

/// <summary>Opening a session is remembered per person, and the list shows the last used ones first. Needs the test database (BASE_TEST_DB).</summary>
public sealed class RecentTests
{
    private static async Task<string> List(AppKit kit, string token, string query = "")
    {
        var response = await kit.Client.SendAsync(kit.Get("/connections" + (query.Length == 0 ? "?view=list" : query), token));
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var counts = response.Headers.GetValues("X-Base-Counts").Single();
        var budget = response.Headers.GetValues("X-Base-Budget").Single();
        Assert.True(Number(counts, "trips") <= Number(budget, "trips"), $"{counts}, budget {budget}");
        Assert.True(Number(counts, "calls") <= Number(budget, "calls"), $"{counts}, budget {budget}");
        return await response.Content.ReadAsStringAsync();
    }

    private static int Number(string text, string name) => int.Parse(System.Text.RegularExpressions.Regex.Match(text, name + @"=(\d+)").Groups[1].Value, System.Globalization.CultureInfo.InvariantCulture);

    private static async Task Open(AppKit kit, string token, Guid id)
    {
        var request = kit.Get("/api/remote/ticket", token);
        request.Method = HttpMethod.Post;
        request.Headers.Add("X-Base", "1");
        request.Headers.Add("Origin", "http://localhost");
        request.Content = new StringContent($"{{\"connection\":\"{id}\",\"cols\":80,\"rows\":24}}", Encoding.UTF8, "application/json");
        var response = await kit.Client.SendAsync(request);
        Assert.True(response.StatusCode == HttpStatusCode.OK, await response.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task The_last_used_stand_first_from_three_connections_on_and_the_name_opens_the_session()
    {
        await using var kit = await AppKit.StartAsync();
        var person = await kit.AddPersonAsync("Test Member", "member");
        var book = kit.App.Services.GetRequiredService<ConnectionBook>();
        var ids = new List<Guid>();
        async Task Add(int n) => ids.Add((await book.SaveAsync(JulOsAccess.Own(person.Id), new ConnectionInput(null, 0, "PC " + n, "ssh", Address: "192.0.2.10", User: "alice", Password: "made-up-secret-pw"), default)).Value.Id);
        await Add(1); await Add(2);
        await Open(kit, person.Token, ids[0]);
        var two = await List(kit, person.Token);
        Assert.DoesNotContain("Zuletzt benutzt", two);      // with two connections the list is short enough
        Assert.Contains($"href=\"/session/{ids[0]}\">", two);
        Assert.Contains($"/connections/{ids[0]}", two);      // editing stays reachable

        for (var n = 3; n <= 6; n++) await Add(n);
        foreach (var i in new[] { 1, 2, 3, 4 }) await Open(kit, person.Token, ids[i]);
        await Open(kit, person.Token, ids[1]);
        var data = kit.App.Services.GetRequiredService<DataSources>();
        Assert.Equal([ids[1], ids[4], ids[3], ids[2], ids[0]], await LastUsed.ListAsync(data, person.Id, default));

        var html = await List(kit, person.Token);
        Assert.Contains("Zuletzt benutzt", html);
        var head = html[..html.IndexOf("</table>", StringComparison.Ordinal)];
        Assert.Equal(["PC 2", "PC 5", "PC 4", "PC 3"], System.Text.RegularExpressions.Regex.Matches(head, $"href=\"/session/[0-9a-f-]+\">(?:(?!</a>).)*?(PC \\d)</a>").Select(m => m.Groups[1].Value));
        Assert.DoesNotContain("Zuletzt benutzt", await List(kit, person.Token, "?q=PC"));

        var other = await kit.AddPersonAsync("Other Member", "member");
        Assert.Empty(await LastUsed.ListAsync(data, other.Id, default));
    }

    [Fact]
    public async Task Only_the_newest_are_kept()
    {
        await using var kit = await AppKit.StartAsync();
        var person = await kit.AddPersonAsync("Test Member", "member");
        var data = kit.App.Services.GetRequiredService<DataSources>();
        var ids = Enumerable.Range(0, LastUsed.Kept + 5).Select(_ => Guid.NewGuid()).ToList();
        foreach (var id in ids) await LastUsed.TouchAsync(data, person.Id, id, default);
        var kept = await LastUsed.ListAsync(data, person.Id, default);
        Assert.Equal(LastUsed.Kept, kept.Count);
        Assert.Equal(ids[^1], kept[0]);
        Assert.DoesNotContain(ids[0], kept);
    }
}
