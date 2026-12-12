using System.Text.Json.Nodes;
using Remote.Integrations.JulOs;

namespace Remote.Tests.Connections;

/// <summary>JulOS in memory: a vault with versions and the 409 of a stale version, a list of machines, and the calls it was asked. No network.</summary>
internal sealed class FakeDoors : IJulOsDoors
{
    public static readonly JulOsAccess Access = new("https://julos.example.com", "jos_made-up-key", "00000000-0000-4000-8000-000000000001", [JulOsLink.Vault, JulOsLink.Hosts, JulOsLink.Agent]);

    public Dictionary<string, (long Version, JsonNode Value)> Vault { get; } = [];
    public List<HostRow> Hosts { get; set; } = [];
    public bool HostsDown { get; set; }
    public bool VaultDown { get; set; }
    public List<string> Calls { get; } = [];

    /// <summary>Runs once, just before the next put is checked: another device changes the entry in between.</summary>
    public Action? BeforeNextPut { get; set; }

    public Task<DoorResult<IReadOnlyList<VaultEntryInfo>>> ListEntriesAsync(JulOsAccess access, CancellationToken ct)
    {
        Calls.Add("list");
        if (VaultDown) return Task.FromResult(DoorResult<IReadOnlyList<VaultEntryInfo>>.Fail(DoorFailure.Unavailable, "unreachable"));
        IReadOnlyList<VaultEntryInfo> list = [.. Vault.OrderBy(e => e.Key, StringComparer.Ordinal).Select(e => new VaultEntryInfo(e.Key, e.Value.Version, e.Value.Value.ToJsonString().Length, DateTimeOffset.UnixEpoch))];
        return Task.FromResult<DoorResult<IReadOnlyList<VaultEntryInfo>>>(new(list));
    }

    public Task<DoorResult<VaultDocument>> GetEntryAsync(JulOsAccess access, string key, CancellationToken ct)
    {
        lock (Calls) Calls.Add("get " + key);
        return Task.FromResult(Vault.TryGetValue(key, out var e) ? new DoorResult<VaultDocument>(new VaultDocument(key, e.Version, DateTimeOffset.UnixEpoch, e.Value.DeepClone())) : DoorResult<VaultDocument>.Fail(DoorFailure.NotFound, "not_found"));
    }

    public Task<DoorResult<long>> PutEntryAsync(JulOsAccess access, string key, JsonNode value, long version, CancellationToken ct)
    {
        Calls.Add($"put {key} @{version}");
        var hook = BeforeNextPut;
        BeforeNextPut = null;
        hook?.Invoke();
        var current = Vault.TryGetValue(key, out var e) ? e.Version : 0;
        if (current != version) return Task.FromResult(DoorResult<long>.Fail(DoorFailure.Conflict, "conflict", current));
        Vault[key] = (current + 1, value.DeepClone());
        return Task.FromResult<DoorResult<long>>(current + 1);
    }

    public Task<DoorResult<bool>> DeleteEntryAsync(JulOsAccess access, string key, long version, CancellationToken ct)
    {
        Calls.Add($"delete {key} @{version}");
        if (!Vault.TryGetValue(key, out var e)) return Task.FromResult(DoorResult<bool>.Fail(DoorFailure.NotFound, "not_found"));
        if (e.Version != version) return Task.FromResult(DoorResult<bool>.Fail(DoorFailure.Conflict, "conflict", e.Version));
        Vault.Remove(key);
        return Task.FromResult<DoorResult<bool>>(true);
    }

    public Task<DoorResult<IReadOnlyList<HostRow>>> ListHostsAsync(JulOsAccess access, CancellationToken ct)
    {
        Calls.Add("hosts");
        return Task.FromResult(HostsDown ? DoorResult<IReadOnlyList<HostRow>>.Fail(DoorFailure.Denied) : new DoorResult<IReadOnlyList<HostRow>>(Hosts));
    }

    /// <summary>What the agent answers (default: 200 without a body); the requests it was asked are in <see cref="AgentCalls"/>.</summary>
    public Func<AgentRequest, DoorResult<AgentReply>> AgentAnswers { get; set; } = _ => new DoorResult<AgentReply>(new AgentReply(200, null));
    public List<(Guid Host, AgentRequest Request)> AgentCalls { get; } = [];

    public Task<DoorResult<AgentReply>> RequestAgentAsync(JulOsAccess access, Guid hostId, AgentRequest request, CancellationToken ct)
    {
        lock (AgentCalls) AgentCalls.Add((hostId, request));
        return Task.FromResult(AgentAnswers(request));
    }
}
