using System.Net;
using Microsoft.Extensions.DependencyInjection;
using Remote.Connections;
using Remote.Integrations.JulOs;

namespace Remote.Tests.Connections;

/// <summary>Colour and label of a connection, and the switch between list and tiles (the mark itself is tested in the base).</summary>
public sealed class ConnectionMarkTests
{
    private static ConnectionInput Pc(string? colour = null, string? label = null) => new(null, 0, "Test-Desktop", "rdp", Address: "192.0.2.10", AskEachTime: true, Colour: colour, Label: label);

    [Fact]
    public void Colour_is_from_the_list_and_a_label_has_at_most_three_characters()
    {
        Assert.True(Pc("9", "\U0001F5A5\uFE0FA").Clean().Check.Ok);
        Assert.False(Pc("10").Clean().Check.Ok);
        Assert.False(Pc("red").Clean().Check.Ok);
        Assert.False(Pc(label: "abcd").Clean().Check.Ok);
    }

    [Fact]
    public void An_entry_keeps_both_and_an_old_one_without_them_reads_fine()
    {
        var id = Guid.NewGuid();
        var (value, secret, _) = Pc("3", "td").Clean();
        var doc = ConnectionJson.Write(new StoredConnection(value, secret));
        var read = ConnectionJson.Read(id, doc)!.Connection;
        Assert.Equal(("3", "td"), (read.Colour, read.Label));
        doc.Remove("colour");
        doc.Remove("label");
        var old = ConnectionJson.Read(id, doc)!.Connection;
        Assert.Equal(("", ""), (old.Colour, old.Label));
    }

    [Fact]
    public async Task The_switch_shows_tiles_and_the_device_keeps_the_choice()
    {
        await using var kit = await AppKit.StartAsync();
        var person = await kit.AddPersonAsync("Test Member", "member");
        var id = (await kit.App.Services.GetRequiredService<ConnectionBook>().SaveAsync(JulOsAccess.Own(person.Id), Pc(), default)).Value.Id;

        var list = await (await kit.Client.SendAsync(kit.Get("/connections?view=list", person.Token))).Content.ReadAsStringAsync();
        Assert.Contains("view=tiles", list);
        Assert.Contains("data-l=\"TES\"", list);
        Assert.DoesNotContain("v-tiles", list);

        var asked = await kit.Client.SendAsync(kit.Get("/connections?view=tiles", person.Token));
        Assert.Equal(HttpStatusCode.OK, asked.StatusCode);
        Assert.Contains(asked.Headers.GetValues("Set-Cookie"), c => c.StartsWith("remote-view=tiles", StringComparison.Ordinal));
        var tiles = await asked.Content.ReadAsStringAsync();
        Assert.Contains("v-tiles", tiles);
        Assert.Contains($"href=\"/session/{id}\"", tiles);

        var request = kit.Get("/connections", person.Token);
        request.Headers.Add("Cookie", "remote-view=tiles");
        Assert.Contains("v-tiles", await (await kit.Client.SendAsync(request)).Content.ReadAsStringAsync());
    }
}
