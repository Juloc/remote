using System.Net;
using System.Text;
using Base.Core;
using Base.Web.Net;
using Microsoft.Extensions.DependencyInjection;
using Remote.Connections;
using Remote.Integrations;
using Remote.Integrations.JulOs;
using Remote.Sessions;
using Remote.Tests.Connections;

namespace Remote.Tests.Sessions;

/// <summary>Machines allowed by name (decision 24, changed on 23 Dec 2026): a name holds over a restart that gives the machine another address, and never opens the server itself.</summary>
public sealed class OwnTargetsTests
{
    private sealed class FakeLink : IJulOsLink
    {
        public ValueTask<Result<JulOsAccess>> OpenAsync(Guid userId, CancellationToken ct) => ValueTask.FromResult<Result<JulOsAccess>>(FakeDoors.Access);
    }

    private static readonly IOutboundPolicy Policy = new RemoteOutboundPolicy();
    private static readonly IReadOnlySet<IPAddress> Closed = new HashSet<IPAddress> { IPAddress.Parse("192.0.2.1"), IPAddress.Parse("192.0.2.9") };

    private static Task<OutboundRules> Rules(string[] lines, string host, params string[] leadsTo) =>
        OwnTargets.Parse(lines).Value.RulesForAsync(host, Policy, (_, _) => Task.FromResult(leadsTo.Select(IPAddress.Parse).ToArray()), Closed, TestContext.Current.CancellationToken);

    [Fact]
    public async Task An_allowed_name_opens_the_address_it_has_now_and_no_other()
    {
        var before = await Rules(["office-pc"], "Office-PC.", "192.0.2.4");
        Assert.Equal([IPNetwork.Parse("192.0.2.4/32")], before.OwnExceptions);
        var after = await Rules(["office-pc"], "office-pc", "192.0.2.7");          // the restart gave it another one
        Assert.Equal([IPNetwork.Parse("192.0.2.7/32")], after.OwnExceptions);
        Assert.Empty((await Rules(["office-pc"], "other-pc", "192.0.2.4")).OwnExceptions!);
        Assert.True(after.BlockOwn);
    }

    [Fact]
    public async Task What_leads_to_the_server_itself_or_its_database_gets_no_exception_also_inside_an_allowed_network()
    {
        Assert.Empty((await Rules(["office-pc", "192.0.2.0/24"], "office-pc", "192.0.2.1")).OwnExceptions!);
        Assert.Empty((await Rules(["192.0.2.0/24"], "192.0.2.9")).OwnExceptions!);
        Assert.Single((await Rules(["192.0.2.0/24"], "192.0.2.5")).OwnExceptions!);
    }

    [Fact]
    public async Task A_machine_of_the_JulOS_list_needs_no_entry_and_still_never_opens_the_server_itself()
    {
        Task<OutboundRules> Listed(string leadsTo) => OwnTargets.None.RulesForAsync("office-pc", Policy, (_, _) => Task.FromResult<IPAddress[]>([IPAddress.Parse(leadsTo)]), Closed, TestContext.Current.CancellationToken, listed: true);
        Assert.Equal([IPNetwork.Parse("192.0.2.4/32")], (await Listed("192.0.2.4")).OwnExceptions);
        Assert.Empty((await Listed("192.0.2.1")).OwnExceptions!);
        Assert.Empty((await Rules([], "office-pc", "192.0.2.4")).OwnExceptions!);          // typed by a person: not without the list
    }

    [Theory]
    [InlineData("office-pc", true)]
    [InlineData("lab-box-1", true)]
    [InlineData("pc.example.com", true)]
    [InlineData("office_pc", true)]
    [InlineData("localhost", false)]
    [InlineData("a.localhost", false)]
    [InlineData("host.docker.internal", false)]
    [InlineData("10.0.0.1", false)]
    [InlineData("192.0.2", false)]
    [InlineData("::1", false)]
    [InlineData("-pc", false)]
    [InlineData("a b", false)]
    [InlineData("pc/24", false)]
    public void A_name_is_the_name_of_a_machine(string entry, bool name) => Assert.Equal(name, OwnTargets.IsName(entry));

    [Fact]
    public void The_setting_takes_names_networks_and_addresses_and_says_what_is_neither()
    {
        var ok = OwnTargets.Parse(["office-pc", "192.0.2.0/24, 192.0.2.7", ""]);
        Assert.True(ok.Ok);
        Assert.Equal(["office-pc"], ok.Value.Names);
        Assert.Equal(2, ok.Value.Networks.Count);
        Assert.False(OwnTargets.Parse(["office pc!", "192.0.2.0/99"]).Ok);
    }

    [Fact]
    public void The_first_address_of_a_network_is_the_server_seen_from_a_container()
    {
        Assert.Equal(IPAddress.Parse("198.51.100.1"), OwnTargets.FirstOf(IPAddress.Parse("198.51.100.5"), 24));
        Assert.Equal(IPAddress.Parse("203.0.113.129"), OwnTargets.FirstOf(IPAddress.Parse("203.0.113.200"), 25));
    }

    [Fact]
    public async Task Only_an_administrator_allows_a_machine_and_the_server_itself_is_never_allowed()
    {
        await using var kit = await AppKit.StartAsync(configure: b => { b.Services.AddSingleton<IJulOsDoors>(new FakeDoors()); b.Services.AddSingleton<IJulOsLink>(new FakeLink()); });
        var admin = await kit.AddPersonAsync("Test Admin", "admin");
        var member = await kit.AddPersonAsync("Test Member", "member");
        var book = kit.App.Services.GetRequiredService<ConnectionBook>();
        var pc = (await book.SaveAsync(FakeDoors.Access, new ConnectionInput(null, 0, "Office PC", "ssh", Address: "office-pc.example.com", User: "u", Password: "made-up-secret-pw"), default)).Value.Id;
        var self = (await book.SaveAsync(FakeDoors.Access, new ConnectionInput(null, 0, "Self", "ssh", Address: "127.0.0.1", User: "u", Password: "made-up-secret-pw"), default)).Value.Id;

        async Task<HttpStatusCode> Allow(Guid id, string token)
        {
            var request = kit.Get("/api/remote/allow-target", token);
            request.Method = HttpMethod.Post;
            request.Headers.Add("X-Base", "1");
            request.Headers.Add("Origin", "http://localhost");
            request.Content = new StringContent($"{{\"connection\":\"{id}\"}}", Encoding.UTF8, "application/json");
            return (await kit.Client.SendAsync(request)).StatusCode;
        }

        Assert.Equal(HttpStatusCode.Forbidden, await Allow(pc, member.Token));
        Assert.Empty((await kit.App.Services.GetRequiredService<SessionSettings>().CurrentAsync(default)).Own.Names);
        Assert.True((int)await Allow(pc, admin.Token) < 300);
        Assert.Equal(["office-pc.example.com"], (await kit.App.Services.GetRequiredService<SessionSettings>().CurrentAsync(default)).Own.Names);
        Assert.Equal(HttpStatusCode.Conflict, await Allow(self, admin.Token));
        Assert.Contains("data-settings=\"1\"", await (await kit.Client.SendAsync(kit.Get($"/session/{pc}/terminal", admin.Token))).Content.ReadAsStringAsync());
        Assert.Contains("data-settings=\"0\"", await (await kit.Client.SendAsync(kit.Get($"/session/{pc}/terminal", member.Token))).Content.ReadAsStringAsync());
    }
}
