using System.Text.Json;
using System.Text.Json.Nodes;
using Base.Accounts;
using Base.Data;
using Remote.Integrations.JulOs;

namespace Remote.Connections;

/// <summary>
/// The connections Remote keeps itself, in its own table (docs/DECISIONS.md 33), with the meaning of the JulOS vault: an entry has a version, a write names the version it read, a stale one is a conflict. The whole entry is sealed
/// (<see cref="RowSecret"/>, bound to the connection and the person), because the address and the user say as much about a home network as the password. Every statement names the person (DATA-01), and each is one statement, so it needs no transaction.
/// </summary>
public sealed class OwnConnections(DataSources data, RowSecret secrets)
{
    /// <summary>The size of an entry the store takes, as the vault of JulOS does.</summary>
    public const int MaxBytes = 64 * 1024;

    // the person is part of what the value is bound to: a row given to another person in the database does not open for them
    private static string Bind(Guid user) => $"own_connections.sealed:{user:D}";

    private VaultDocument Map(Guid user, Guid id, string sealedText, long version, DateTimeOffset updated)
    {
        JsonNode? value = null;
        if (secrets.Open(Bind(user), id, sealedText) is { } text)
            try { value = JsonNode.Parse(text); } catch (JsonException) { /* not ours: shown as unreadable, kept as it is */ }
        return new VaultDocument(ConnectionJson.KeyOf(id), version, updated, value);
    }

    /// <summary>Every connection of the person, in one statement. A value that does not open has no value (the list says how many).</summary>
    public async Task<IReadOnlyList<VaultDocument>> ListAsync(Guid user, CancellationToken ct) =>
        await data.Read.QueryAsync("select id, sealed, version, updated_at from own_connections where user_id = $1 order by id", r => Map(user, r.GetGuid(0), r.GetString(1), r.GetInt64(2), r.GetFieldValue<DateTimeOffset>(3)), ct, user);

    public Task<VaultDocument?> GetAsync(Guid user, Guid id, CancellationToken ct) =>
        data.Read.FirstAsync("select sealed, version, updated_at from own_connections where user_id = $1 and id = $2", r => Map(user, id, r.GetString(0), r.GetInt64(1), r.GetFieldValue<DateTimeOffset>(2)), ct, user, id);

    /// <summary><paramref name="version"/> 0 creates, N replaces only at version N. Gives the new version, <see cref="DoorFailure.Conflict"/> for a stale one, <see cref="DoorFailure.NotFound"/> for one the person does not have here.</summary>
    public async Task<DoorResult<long>> PutAsync(Guid user, Guid id, JsonNode value, long version, CancellationToken ct)
    {
        var text = value.ToJsonString();
        if (System.Text.Encoding.UTF8.GetByteCount(text) > MaxBytes) return DoorResult<long>.Fail(DoorFailure.TooLarge);
        var box = secrets.Seal(Bind(user), id, text);
        var now = version == 0
            ? await data.Write.ScalarAsync<long?>("insert into own_connections (user_id, id, sealed) values ($1, $2, $3) on conflict do nothing returning version", ct, user, id, box)
            : await data.Write.ScalarAsync<long?>("update own_connections set sealed = $3, version = version + 1, updated_at = now() where user_id = $1 and id = $2 and version = $4 returning version", ct, user, id, box, version);
        return now is { } done ? done : await WhyNotAsync<long>(user, id, ct);
    }

    public async Task<DoorResult<bool>> DeleteAsync(Guid user, Guid id, long version, CancellationToken ct)
    {
        var gone = await data.Write.ScalarAsync<long?>("delete from own_connections where user_id = $1 and id = $2 and version = $3 returning version", ct, user, id, version);
        return gone is not null ? true : await WhyNotAsync<bool>(user, id, ct);
    }

    private async Task<DoorResult<T>> WhyNotAsync<T>(Guid user, Guid id, CancellationToken ct) =>
        await data.Write.ScalarAsync<long?>("select version from own_connections where user_id = $1 and id = $2", ct, user, id) is { } current ? DoorResult<T>.Fail(DoorFailure.Conflict, version: current) : DoorResult<T>.Fail(DoorFailure.NotFound);
}

/// <summary>
/// The two places a connection can be in, behind the one face the <see cref="ConnectionBook"/> knows: Remote's own table (<see cref="OwnConnections"/>) and the vault of JulOS. Without JulOS (<see cref="JulOsAccess.IsOwn"/>) only the own table is used and JulOS
/// is never called. With JulOS a new connection goes into its vault, the own ones stay where they are and are shown with the others, and a change or a delete goes to where the connection is. The machines and their agents are always JulOS's.
/// </summary>
public sealed class ConnectionStores(IJulOsDoors julos, OwnConnections own) : IJulOsDoors
{
    /// <summary>Both lists. JulOS not answering does not hide the person's own connections: they come with the reason (<see cref="VaultRead.Hub"/>); without any the reason is the answer, because an empty list would be wrong.</summary>
    public async Task<DoorResult<VaultRead>> ReadAllAsync(JulOsAccess access, Func<string, bool> wanted, CancellationToken ct)
    {
        var mine = await own.ListAsync(access.UserId, ct);
        if (access.IsOwn) return new VaultRead(mine);
        var there = await julos.ReadAllAsync(access, wanted, ct);
        if (there.Ok) return new VaultRead([.. mine, .. there.Value!.Items]);
        return mine.Count > 0 ? new VaultRead(mine, there.Failure) : there;
    }

    public async Task<DoorResult<IReadOnlyList<VaultEntryInfo>>> ListEntriesAsync(JulOsAccess access, CancellationToken ct)
    {
        IReadOnlyList<VaultEntryInfo> mine = [.. (await own.ListAsync(access.UserId, ct)).Select(e => new VaultEntryInfo(e.Key, e.Version, 0, e.Updated))];
        if (access.IsOwn) return new DoorResult<IReadOnlyList<VaultEntryInfo>>(mine);
        var there = await julos.ListEntriesAsync(access, ct);
        return there.Ok ? new DoorResult<IReadOnlyList<VaultEntryInfo>>([.. mine, .. there.Value!]) : there;
    }

    public async Task<DoorResult<VaultDocument>> GetEntryAsync(JulOsAccess access, string key, CancellationToken ct)
    {
        if (ConnectionJson.IdOf(key) is { } id && await own.GetAsync(access.UserId, id, ct) is { } mine) return mine;
        return access.IsOwn ? DoorResult<VaultDocument>.Fail(DoorFailure.NotFound) : await julos.GetEntryAsync(access, key, ct);
    }

    public async Task<DoorResult<long>> PutEntryAsync(JulOsAccess access, string key, JsonNode value, long version, CancellationToken ct)
    {
        if (ConnectionJson.IdOf(key) is { } id && (access.IsOwn || version > 0))
        {
            var mine = await own.PutAsync(access.UserId, id, value, version, ct);
            if (access.IsOwn || mine.Failure != DoorFailure.NotFound) return mine;
        }
        return access.IsOwn ? DoorResult<long>.Fail(DoorFailure.NotFound) : await julos.PutEntryAsync(access, key, value, version, ct);
    }

    public async Task<DoorResult<bool>> DeleteEntryAsync(JulOsAccess access, string key, long version, CancellationToken ct)
    {
        if (ConnectionJson.IdOf(key) is { } id)
        {
            var mine = await own.DeleteAsync(access.UserId, id, version, ct);
            if (access.IsOwn || mine.Failure != DoorFailure.NotFound) return mine;
        }
        return access.IsOwn ? DoorResult<bool>.Fail(DoorFailure.NotFound) : await julos.DeleteEntryAsync(access, key, version, ct);
    }

    public Task<DoorResult<IReadOnlyList<HostRow>>> ListHostsAsync(JulOsAccess access, CancellationToken ct) =>
        access.IsOwn ? Task.FromResult(new DoorResult<IReadOnlyList<HostRow>>([])) : julos.ListHostsAsync(access, ct);

    public Task<DoorResult<AgentReply>> RequestAgentAsync(JulOsAccess access, Guid hostId, AgentRequest request, CancellationToken ct) =>
        access.IsOwn ? Task.FromResult(DoorResult<AgentReply>.Fail(DoorFailure.NoAgent)) : julos.RequestAgentAsync(access, hostId, request, ct);
}
