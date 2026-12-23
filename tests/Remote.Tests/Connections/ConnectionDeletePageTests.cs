using System.Net;
using Base.Accounts;
using Base.Core;
using Base.Service;
using Microsoft.Extensions.DependencyInjection;
using Remote.Connections;
using Remote.Integrations.JulOs;

namespace Remote.Tests.Connections;

/// <summary>
/// The delete of a connection is a small dialog over the list or the edit page (decision 483) and a page without script; it names the connection in its title, a post deletes for good (no bin: the connections live in the JulOS vault,
/// docs/DECISIONS.md) and comes back to the list. The settings page leads to the areas and the installation settings are an area for the administrator. Needs the test database (BASE_TEST_DB).
/// </summary>
public sealed class ConnectionDeletePageTests
{
    private sealed class FakeLink : IJulOsLink
    {
        public ValueTask<Result<JulOsAccess>> OpenAsync(Guid userId, CancellationToken ct) => ValueTask.FromResult<Result<JulOsAccess>>(FakeDoors.Access);
    }

    private static Task<AppKit> Start(FakeDoors doors) => AppKit.StartAsync(configure: b =>
    {
        b.Services.AddSingleton<IJulOsDoors>(doors);
        b.Services.AddSingleton<IJulOsLink>(new FakeLink());
    });

    private static async Task<Guid> Add(AppKit kit, string name)
    {
        var saved = await kit.App.Services.GetRequiredService<ConnectionBook>().SaveAsync(FakeDoors.Access, new ConnectionInput(null, 0, name, "rdp", Address: "192.0.2.77", User: "alice", Password: "made-up-secret-pw"), default);
        return saved.Value.Id;
    }

    private static HttpRequestMessage Post(AppKit kit, string url, string token, bool dialog)
    {
        var request = kit.Get(url, token);
        request.Method = HttpMethod.Post;
        request.Headers.Add("X-Base", "1");
        request.Headers.Add("Origin", "http://localhost");
        if (dialog) request.Headers.Add("X-Base-Dialog", "1");
        request.Content = new FormUrlEncodedContent(new Dictionary<string, string>());
        return request;
    }

    [Fact]
    public async Task The_delete_page_is_a_dialog_that_names_the_connection_and_the_list_and_edit_page_link_to_it_as_a_dialog()
    {
        await using var kit = await Start(new FakeDoors());
        var person = await kit.AddPersonAsync("Test Member", "member");
        var id = await Add(kit, "Office PC");

        var page = await kit.Client.SendAsync(kit.Get($"/connections/{id}/delete", person.Token));
        Assert.Equal(HttpStatusCode.OK, page.StatusCode);
        var html = await page.Content.ReadAsStringAsync();
        Assert.Contains("„Office PC“ löschen?", html);              // the title names the connection (Confirm.TitleValues)
        Assert.Contains($"action=\"/connections/{id}/delete\"", html);
        Assert.Contains($"href=\"/connections/{id}\"", html);        // cancel leads back; without script this is the page a person came from

        var list = await (await kit.Client.SendAsync(kit.Get("/connections", person.Token))).Content.ReadAsStringAsync();
        Assert.Contains("data-dialog", list);                         // the row menu's delete opens the dialog (script), the link is the page without script
        Assert.Contains("c/DialogHost.js", list, StringComparison.OrdinalIgnoreCase);
        var edit = await (await kit.Client.SendAsync(kit.Get($"/connections/{id}", person.Token))).Content.ReadAsStringAsync();
        Assert.Contains("data-dialog", edit);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task A_post_deletes_for_good_and_comes_back_to_the_list(bool asDialog)
    {
        var doors = new FakeDoors();
        await using var kit = await Start(doors);
        var person = await kit.AddPersonAsync("Test Member", "member");
        var id = await Add(kit, "Office PC");

        var response = await kit.Client.SendAsync(Post(kit, $"/connections/{id}/delete", person.Token, asDialog));
        Assert.Equal(asDialog ? HttpStatusCode.NoContent : HttpStatusCode.SeeOther, response.StatusCode);
        var to = asDialog ? response.Headers.GetValues("X-Base-Location").Single() : response.Headers.Location!.OriginalString;
        Assert.Equal("/connections", to);
        Assert.DoesNotContain(doors.Vault.Keys, k => k.Contains(id.ToString()));             // gone from the vault: there is no bin, nothing to undo

        var again = await kit.Client.SendAsync(kit.Get($"/connections/{id}/delete", person.Token));
        Assert.Equal(HttpStatusCode.NotFound, again.StatusCode);
    }

    [Fact]
    public async Task The_settings_page_lists_the_areas_and_the_installation_settings_are_an_area_for_the_administrator_only()
    {
        await using var kit = await Start(new FakeDoors());
        var admin = await kit.AddPersonAsync("Test Admin", Roles.Admin);
        var member = await kit.AddPersonAsync("Test Member", "member");

        var adminPage = await kit.Client.SendAsync(kit.Get("/administration", admin.Token));      // the installation's settings have a list of their own (base decision 859)
        Assert.Equal(HttpStatusCode.OK, adminPage.StatusCode);
        var html = await adminPage.Content.ReadAsStringAsync();
        Assert.Contains("href=\"/settings/remote\"", html);          // the area is in the settings menu (UI-12)

        var memberPage = await (await kit.Client.SendAsync(kit.Get("/settings", member.Token))).Content.ReadAsStringAsync();
        Assert.DoesNotContain("href=\"/settings/remote\"", memberPage);
        var denied = await kit.Client.SendAsync(kit.Get("/settings/remote", member.Token));
        Assert.NotEqual(HttpStatusCode.OK, denied.StatusCode);       // the page checks its own right (SEC-03)

        var sub = await (await kit.Client.SendAsync(kit.Get("/settings/remote", admin.Token))).Content.ReadAsStringAsync();
        Assert.Contains("href=\"/administration\"", sub);              // and their pages go back to it
    }
}
