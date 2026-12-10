using System.Net;
using System.Text;
using System.Text.Json.Nodes;
using Microsoft.Extensions.DependencyInjection;
using Remote.Connections;
using Remote.Integrations.JulOs;
using Remote.Tests.Connections;

namespace Remote.Tests.Vault;

/// <summary>
/// "Remember for this connection" (decision 11): the id of the item is kept in the vault entry of the connection. Two people, each with a JulOS vault of their own: the door takes the connection from the vault of the person who calls,
/// so a connection of another person is not found, and nothing of theirs changes. Needs the test database (BASE_TEST_DB).
/// </summary>
public sealed class VaultItemTests
{
    private const string ItemId = "0f8b6d2e-5c1a-4e7b-9a3d-123456789abc";

    /// <summary>One JulOS vault per key, as JulOS has one per person.</summary>
    private sealed class PerPersonDoors : IJulOsDoors
    {
        public Dictionary<string, FakeDoors> Vaults { get; } = [];
        private FakeDoors Of(JulOsAccess a) => Vaults.TryGetValue(a.Key, out var d) ? d : Vaults[a.Key] = new FakeDoors();
        public Task<DoorResult<IReadOnlyList<VaultEntryInfo>>> ListEntriesAsync(JulOsAccess access, CancellationToken ct) => Of(access).ListEntriesAsync(access, ct);
        public Task<DoorResult<VaultDocument>> GetEntryAsync(JulOsAccess access, string key, CancellationToken ct) => Of(access).GetEntryAsync(access, key, ct);
        public Task<DoorResult<long>> PutEntryAsync(JulOsAccess access, string key, JsonNode value, long version, CancellationToken ct) => Of(access).PutEntryAsync(access, key, value, version, ct);
        public Task<DoorResult<bool>> DeleteEntryAsync(JulOsAccess access, string key, long version, CancellationToken ct) => Of(access).DeleteEntryAsync(access, key, version, ct);
        public Task<DoorResult<IReadOnlyList<HostRow>>> ListHostsAsync(JulOsAccess access, CancellationToken ct) => Of(access).ListHostsAsync(access, ct);
        public Task<DoorResult<AgentReply>> RequestAgentAsync(JulOsAccess access, Guid hostId, AgentRequest request, CancellationToken ct) => Of(access).RequestAgentAsync(access, hostId, request, ct);
    }

    private sealed class PerPersonLink : IJulOsLink
    {
        public ValueTask<Base.Core.Result<JulOsAccess>> OpenAsync(Guid userId, CancellationToken ct) =>
            ValueTask.FromResult<Base.Core.Result<JulOsAccess>>(new JulOsAccess("https://julos.example.com", "jos_" + userId.ToString("N"), userId.ToString("D"), [JulOsLink.Vault, JulOsLink.Hosts, JulOsLink.Agent]));
    }

    private static HttpRequestMessage Post(AppKit kit, string token, string body)
    {
        var request = kit.Get("/api/remote/vault-item", token);
        request.Method = HttpMethod.Post;
        request.Headers.Add("X-Base", "1");
        request.Headers.Add("Origin", "http://localhost");
        request.Content = new StringContent(body, Encoding.UTF8, "application/json");
        return request;
    }

    [Fact]
    public async Task A_person_remembers_an_item_at_their_own_connection_and_never_at_another_persons()
    {
        var doors = new PerPersonDoors();
        await using var kit = await AppKit.StartAsync(configure: b =>
        {
            b.Services.AddSingleton<IJulOsDoors>(doors);
            b.Services.AddSingleton<IJulOsLink>(new PerPersonLink());
        });
        var alice = await kit.AddPersonAsync("Alice Test", "member");
        var bob = await kit.AddPersonAsync("Bob Test", "member");
        var book = kit.App.Services.GetRequiredService<ConnectionBook>();
        var aliceAccess = new JulOsAccess("https://julos.example.com", "jos_" + alice.Id.ToString("N"), alice.Id.ToString("D"), [JulOsLink.Vault]);
        var bobAccess = new JulOsAccess("https://julos.example.com", "jos_" + bob.Id.ToString("N"), bob.Id.ToString("D"), [JulOsLink.Vault]);
        var mine = (await book.SaveAsync(aliceAccess, new ConnectionInput(null, 0, "Alice PC", "rdp", Address: "192.0.2.10", User: "alice", Password: "made-up-secret"), default)).Value.Id;
        var his = (await book.SaveAsync(bobAccess, new ConnectionInput(null, 0, "Bob PC", "rdp", Address: "192.0.2.20", User: "bob", Password: "made-up-secret-2"), default)).Value.Id;

        // Bob names Alice's connection: it is not in his vault, so nothing is found and nothing of Alice's is written
        var stolen = await kit.Client.SendAsync(Post(kit, bob.Token, $"{{\"connection\":\"{mine}\",\"item\":\"{ItemId}\"}}"));
        Assert.Equal(HttpStatusCode.NotFound, stolen.StatusCode);
        Assert.Null(doors.Vaults[aliceAccess.Key].Vault[$"conn.{mine:D}"].Value["vaultItem"]);
        Assert.Equal(1, doors.Vaults[aliceAccess.Key].Vault[$"conn.{mine:D}"].Version);
        Assert.DoesNotContain(doors.Vaults[aliceAccess.Key].Calls, c => c.StartsWith("put", StringComparison.Ordinal) && c.Contains("@1", StringComparison.Ordinal) && !c.Contains(mine.ToString("D"), StringComparison.Ordinal));

        // Alice does it at her own: stored, and Bob's connection is as it was
        var ok = await kit.Client.SendAsync(Post(kit, alice.Token, $"{{\"connection\":\"{mine}\",\"item\":\"{ItemId}\"}}"));
        Assert.Equal(HttpStatusCode.NoContent, ok.StatusCode);
        Assert.Equal(ItemId, doors.Vaults[aliceAccess.Key].Vault[$"conn.{mine:D}"].Value["vaultItem"]!.GetValue<string>());
        Assert.Null(doors.Vaults[bobAccess.Key].Vault[$"conn.{his:D}"].Value["vaultItem"]);
        Assert.False(doors.Vaults[bobAccess.Key].Vault.ContainsKey($"conn.{mine:D}"));

        // a wrong id is refused at its field, and the item can be forgotten again
        var bad = await kit.Client.SendAsync(Post(kit, alice.Token, $"{{\"connection\":\"{mine}\",\"item\":\"<b>x</b>\"}}"));
        Assert.Equal(HttpStatusCode.BadRequest, bad.StatusCode);
        var forget = await kit.Client.SendAsync(Post(kit, alice.Token, $"{{\"connection\":\"{mine}\",\"item\":\"\"}}"));
        Assert.Equal(HttpStatusCode.NoContent, forget.StatusCode);
        Assert.Null(doors.Vaults[aliceAccess.Key].Vault[$"conn.{mine:D}"].Value["vaultItem"]);
    }

    [Fact]
    public async Task Without_a_session_nothing_is_written()
    {
        var doors = new PerPersonDoors();
        await using var kit = await AppKit.StartAsync(configure: b =>
        {
            b.Services.AddSingleton<IJulOsDoors>(doors);
            b.Services.AddSingleton<IJulOsLink>(new PerPersonLink());
        });
        var request = new HttpRequestMessage(HttpMethod.Post, "/api/remote/vault-item") { Content = new StringContent($"{{\"connection\":\"{Guid.NewGuid()}\",\"item\":\"{ItemId}\"}}", Encoding.UTF8, "application/json") };
        request.Headers.Add("X-Base", "1");
        request.Headers.Add("Origin", "http://localhost");
        var response = await kit.Client.SendAsync(request);
        Assert.True(response.StatusCode is HttpStatusCode.Unauthorized or HttpStatusCode.Forbidden or HttpStatusCode.BadRequest, response.StatusCode.ToString());
        Assert.Empty(doors.Vaults);
    }
}
