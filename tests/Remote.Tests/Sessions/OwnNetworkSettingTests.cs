using System.Net;
using System.Text.Json;
using Base.Accounts;
using Base.Web.Net;
using Base.Web.Settings;
using Microsoft.Extensions.DependencyInjection;
using Remote.Sessions;

namespace Remote.Tests.Sessions;

/// <summary>The setting "networks allowed although own" (decision 24): the rule, the page that names every wrong entry, and the rules a session gets from it (needs BASE_TEST_DB for the page tests).</summary>
public sealed class OwnNetworkSettingTests
{
    private static SettingRule Rule() => SessionSettingRules.All.Single(r => r.Key == SessionSettingRules.OwnNetworks);

    private static string? Stored(string json)
    {
        using var doc = JsonDocument.Parse(json);
        return Rule().Normalize(doc.RootElement.Clone());
    }

    [Fact]
    public void The_setting_is_one_for_the_installation_that_only_an_administrator_changes() => Assert.Equal(SettingScope.Instance, Rule().Scope);

    [Theory]
    [InlineData("[\"192.0.2.0/24\"]")]
    [InlineData("[\"192.0.2.0/24\",\"198.51.100.7\",\"2001:db8::/32\"]")]
    [InlineData("[\"studio-pc\"]")]                  // a machine by its name: its address may change (OwnTargets)
    [InlineData("[]")]
    public void The_rule_accepts_networks_and_addresses(string given) => Assert.NotNull(Stored(given));

    [Theory]
    [InlineData("[\"not_a/network\"]")]
    [InlineData("[\"192.0.2.0/24\",\"300.1.1.1\"]")]
    [InlineData("[\"127.0.0.0/8\"]")]                  // the loopback can never be allowed
    [InlineData("[\"0.0.0.0/0\"]")]                    // too wide
    [InlineData("\"192.0.2.0/24\"")]                   // not a list
    public void The_rule_refuses_everything_else(string given) => Assert.Null(Stored(given));

    [Fact]
    public void The_rule_checks_the_joined_list_and_its_cap_of_fifty_networks()
    {
        // 26 items of two networks each pass an item check alone but are 52 networks together: the base's cap holds over the whole list
        string Items(int n) => string.Join(",", Enumerable.Range(0, n).Select(i => $"\"192.0.{i}.0/24 198.51.{i}.0/24\""));
        Assert.Null(Stored($"[{Items(26)}]"));
        Assert.NotNull(Stored($"[{Items(25)}]"));
        // one wrong entry inside an item that carries several
        Assert.Null(Stored("[\"192.0.2.0/24 300.1.1.1\"]"));
    }

    private static async Task<HttpResponseMessage> Save(AppKit kit, string token, string networks)
    {
        var request = kit.Get("/settings/remote", token);
        request.Method = HttpMethod.Post;
        request.Headers.Add("X-Base", "1");
        request.Headers.Add("Origin", "http://localhost");
        request.Content = new FormUrlEncodedContent(new Dictionary<string, string> { ["remote.keep_seconds"] = "300", ["remote.max_sessions"] = "8", [SessionSettingRules.OwnNetworks] = networks });
        return await kit.Client.SendAsync(request);
    }

    [Fact]
    public async Task A_saved_list_reaches_the_rules_of_the_next_session()
    {
        await using var kit = await AppKit.StartAsync();
        var admin = await kit.AddPersonAsync("Test Admin", Roles.Admin);
        var saved = await Save(kit, admin.Token, "192.0.2.0/24\n198.51.100.7");
        Assert.Equal(HttpStatusCode.SeeOther, saved.StatusCode);

        var limits = await kit.App.Services.GetRequiredService<SessionSettings>().CurrentAsync(default);
        Assert.True(limits.Network.BlockOwn);
        Assert.Equal(2, limits.Network.OwnExceptions!.Count);
        Assert.Contains(limits.Network.OwnExceptions, n => n.Contains(IPAddress.Parse("192.0.2.9")));
    }

    [Fact]
    public async Task Every_wrong_entry_is_named_at_once_and_nothing_is_saved()
    {
        await using var kit = await AppKit.StartAsync();
        var admin = await kit.AddPersonAsync("Test Admin", Roles.Admin);
        var refused = await Save(kit, admin.Token, "198.51.100.0/24\nnot_a/network\n300.1.1.1\n127.0.0.0/8");
        var html = await refused.Content.ReadAsStringAsync();
        Assert.Equal(HttpStatusCode.UnprocessableEntity, refused.StatusCode);
        Assert.Contains("not_a/network", html);
        Assert.Contains("300.1.1.1", html);
        Assert.Contains("127.0.0.0/8", html);
        Assert.DoesNotContain("198.51.100.0/24,", html);     // the good line is not named as wrong
        Assert.False((await kit.App.Services.GetRequiredService<SettingsStore>().GetInstanceAsync()).ContainsKey(SessionSettingRules.OwnNetworks));
    }

    [Fact]
    public async Task A_member_who_is_no_administrator_cannot_save_it()
    {
        await using var kit = await AppKit.StartAsync();
        var member = await kit.AddPersonAsync("Test Member", "member");
        var response = await Save(kit, member.Token, "192.0.2.0/24");
        Assert.NotEqual(HttpStatusCode.SeeOther, response.StatusCode);
        Assert.False((await kit.App.Services.GetRequiredService<SettingsStore>().GetInstanceAsync()).ContainsKey(SessionSettingRules.OwnNetworks));
    }

    [Fact]
    public async Task Without_the_setting_the_rules_have_no_exception()
    {
        await using var kit = await AppKit.StartAsync();
        var limits = await kit.App.Services.GetRequiredService<SessionSettings>().CurrentAsync(default);
        Assert.True(limits.Network.BlockOwn);
        Assert.Empty(limits.Network.OwnExceptions ?? []);
    }
}
