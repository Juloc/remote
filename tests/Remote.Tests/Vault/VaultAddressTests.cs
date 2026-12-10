using System.Net;
using System.Text.Json;
using Base.Accounts;
using Base.Web.Settings;
using Microsoft.Extensions.DependencyInjection;
using Remote.Vault;

namespace Remote.Tests.Vault;

/// <summary>
/// The server side of the vault's settings (SEC-02, decision 450, OPS-03): the rule of <c>remote.vault.address</c> and what the content policy of a page then says. The rule is pure; the pages run on the app in memory
/// (needs BASE_TEST_DB).
/// </summary>
public sealed class VaultAddressTests
{
    private static string? Stored(string json)
    {
        using var doc = JsonDocument.Parse(json);
        return VaultSettingRules.Normalize(doc.RootElement.Clone());
    }

    [Theory]
    [InlineData("\"https://vault.example.com\"", "\"https://vault.example.com\"")]
    [InlineData("\"https://vault.example.com:443/\"", "\"https://vault.example.com\"")]
    [InlineData("\"  HTTPS://Vault.Example.com:8443  \"", "\"https://vault.example.com:8443\"")]
    [InlineData("\"\"", "\"\"")]                                    // empty: the vault is off
    public void The_rule_accepts_an_https_origin_and_writes_it_in_one_form(string given, string expected) => Assert.Equal(expected, Stored(given));

    [Theory]
    [InlineData("\"http://vault.example.com\"")]                     // not https
    [InlineData("\"vault.example.com\"")]                             // no scheme
    [InlineData("\"https://vault.example.com/path\"")]               // a path
    [InlineData("\"https://vault.example.com/?x=1\"")]               // a query
    [InlineData("\"https://*.example.com\"")]                         // a wildcard
    [InlineData("\"https://user@vault.example.com\"")]               // a user
    [InlineData("\"https://vault.example.com; script-src *\"")]      // would widen the policy
    [InlineData("\"https://a.example.com https://b.example.com\"")]  // two sources
    [InlineData("42")]
    [InlineData("null")]
    [InlineData("[\"https://vault.example.com\"]")]
    public void The_rule_refuses_everything_else(string given) => Assert.Null(Stored(given));

    private static async Task<string> PolicyOf(AppKit kit, string token)
    {
        var response = await kit.Client.SendAsync(kit.Get("/settings/remote", token));
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        return response.Headers.GetValues("Content-Security-Policy").Single();
    }

    [Fact]
    public async Task A_page_names_the_vault_in_connect_src_only_when_one_is_set_and_always_allows_wasm()
    {
        await using var kit = await AppKit.StartAsync();
        var admin = await kit.AddPersonAsync("Test Admin", Roles.Admin);

        var empty = await PolicyOf(kit, admin.Token);
        Assert.Contains("connect-src 'self';", empty);
        Assert.Contains("script-src 'self' 'wasm-unsafe-eval';", empty);
        Assert.DoesNotContain("vault.example.com", empty);

        await kit.App.Services.GetRequiredService<SettingsStore>().SetInstanceAsync(VaultSettingRules.Address, "\"https://vault.example.com\"");
        await kit.App.Services.GetRequiredService<VaultAddress>().LoadAsync();
        var set = await PolicyOf(kit, admin.Token);
        Assert.Contains("connect-src 'self' https://vault.example.com;", set);
        Assert.Contains("script-src 'self' 'wasm-unsafe-eval';", set);
        Assert.DoesNotContain("unsafe-eval'", set.Replace("'wasm-unsafe-eval'", ""));
    }

    private static async Task<HttpResponseMessage> Save(AppKit kit, string token, string address)
    {
        var request = kit.Get("/settings/remote", token);
        request.Method = HttpMethod.Post;
        request.Headers.Add("X-Base", "1");
        request.Headers.Add("Origin", "http://localhost");
        request.Content = new FormUrlEncodedContent(new Dictionary<string, string> { ["remote.keep_seconds"] = "300", ["remote.max_sessions"] = "8", [VaultSettingRules.Address] = address });
        return await kit.Client.SendAsync(request);
    }

    [Fact]
    public async Task Saving_the_page_stores_the_normal_form_and_the_next_page_has_it_at_once_and_an_empty_value_turns_it_off()
    {
        await using var kit = await AppKit.StartAsync();
        var admin = await kit.AddPersonAsync("Test Admin", Roles.Admin);

        var saved = await Save(kit, admin.Token, "https://vault.example.com:443/");
        Assert.Equal(HttpStatusCode.SeeOther, saved.StatusCode);
        Assert.Contains("connect-src 'self' https://vault.example.com;", await PolicyOf(kit, admin.Token));
        var stored = await kit.App.Services.GetRequiredService<SettingsStore>().GetInstanceAsync();
        Assert.Equal("\"https://vault.example.com\"", stored[VaultSettingRules.Address]);

        var off = await Save(kit, admin.Token, "");
        Assert.Equal(HttpStatusCode.SeeOther, off.StatusCode);
        Assert.DoesNotContain("vault.example.com", await PolicyOf(kit, admin.Token));
    }

    [Theory]
    [InlineData("http://vault.example.com")]
    [InlineData("https://vault.example.com/vault")]
    [InlineData("https://*.example.com")]
    public async Task A_wrong_address_is_shown_at_its_field_with_its_own_text_and_nothing_changes(string address)
    {
        await using var kit = await AppKit.StartAsync();
        var admin = await kit.AddPersonAsync("Test Admin", Roles.Admin);

        var refused = await Save(kit, admin.Token, address);
        var html = await refused.Content.ReadAsStringAsync();       // the test person reads German
        Assert.Equal(HttpStatusCode.UnprocessableEntity, refused.StatusCode);
        Assert.Contains("Nimm eine https-Adresse ohne Pfad", html);
        Assert.DoesNotContain("vault.example.com;", await PolicyOf(kit, admin.Token));
        Assert.False((await kit.App.Services.GetRequiredService<SettingsStore>().GetInstanceAsync()).ContainsKey(VaultSettingRules.Address));
    }
}
