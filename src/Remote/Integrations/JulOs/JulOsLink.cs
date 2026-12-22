using Base.Accounts;
using Base.Core;
using Base.Data;

namespace Remote.Integrations.JulOs;

/// <summary>
/// Finds what a call to JulOS needs for one person: the connection this app made to JulOS (<c>/settings/connect</c>, as the hub, with the extra rights <c>vault</c>, <c>hosts</c> and <c>agent</c> that the app declares in
/// <c>BaseAppOptions.HubScopes</c>, decision 416; the key is the hub's one key, opened by <see cref="AppConnections"/>) and the <c>sub</c> JulOS gave the person at sign-in (<c>users.hub_sub</c>). An execute service, so it
/// reads on its own connection. Without JulOS the answer is the person's own store (<see cref="JulOsAccess.Own"/>).
/// </summary>
public sealed class JulOsLink(DataSources data, AppConnections connections) : IJulOsLink
{
    public const string Vault = "vault", Hosts = "hosts", Agent = "agent";

    /// <summary>The rights this app asks the hub for besides the built-in ones; the one list the app's definition and the checks share.</summary>
    public static readonly string[] HubScopes = [Vault, Hosts, Agent];

    /// <summary>The code of the one answer for "this person cannot be served by JulOS now": not signed in through JulOS, or JulOS not connected. The text tells where to connect.</summary>
    public const string Missing = "julos.missing", NoVaultRight = "julos.scope";

    private const string LookSql = "select (select hub_sub from users where id = $1), (select origin from app_connections where kind = 'hub' order by linked_at desc limit 1)";

    private static string? Text(Npgsql.NpgsqlDataReader r, int i) => r.IsDBNull(i) ? null : r.GetString(i);

    public async ValueTask<Result<JulOsAccess>> OpenAsync(Guid userId, CancellationToken ct)
    {
        // one trip: the person's sub and the origin of the one connection of kind "hub", which is JulOS; its key and granted rights come from AppConnections
        var (sub, hub) = (await data.Read.QueryAsync(LookSql, r => (Text(r, 0), Text(r, 1)), ct, userId))[0];
        // no JulOS at all: Remote on its own, nothing to say about it (docs/DECISIONS.md 33)
        if (string.IsNullOrWhiteSpace(sub) && hub is null) return JulOsAccess.Own(userId);
        var access = From(sub, string.IsNullOrWhiteSpace(sub) || hub is null ? null : await connections.GetAsync(hub, ct));
        // JulOS is part of this installation but cannot serve this person: their own connections work, and the list says what is missing
        return access.Ok ? access.Value with { UserId = userId } : JulOsAccess.Own(userId, access.Error!.Code);
    }

    /// <summary>The access of a person from the two parts (pure: the tests use it). Null parts are "not there".</summary>
    internal static Result<JulOsAccess> From(string? sub, AppConnection? connection)
    {
        if (string.IsNullOrWhiteSpace(sub) || connection is null) return Fail(Missing);
        if (!connection.Scopes.Contains(Vault, StringComparer.Ordinal)) return Fail(NoVaultRight);
        return new JulOsAccess(connection.Base, connection.Key, sub, connection.Scopes);
    }

    private static Error Fail(string code) => new(ErrorKind.Unavailable, code, code == Missing ? "JulOS is not connected for this person." : "The connection to JulOS lacks the right 'vault'.");
}
