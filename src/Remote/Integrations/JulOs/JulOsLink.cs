using Base.Accounts;
using Base.Core;
using Base.Data;

namespace Remote.Integrations.JulOs;

/// <summary>
/// Finds what a call to JulOS needs for one person: the connection this app made to JulOS (<c>/settings/connect</c>, as the hub, with the extra rights <c>vault</c>, <c>hosts</c> and <c>agent</c> that the app declares in
/// <c>BaseAppOptions.HubScopes</c>, decision 416; the key is the hub's one key, opened by <see cref="AppConnections"/>) and the <c>sub</c> JulOS gave the person at sign-in (<c>users.hub_sub</c>). An execute service, so it
/// reads on its own connection.
/// </summary>
public sealed class JulOsLink(DataSources data, AppConnections connections) : IJulOsLink
{
    public const string Vault = "vault", Hosts = "hosts", Agent = "agent";

    /// <summary>The rights this app asks the hub for besides the built-in ones; the one list the app's definition and the checks share.</summary>
    public static readonly string[] HubScopes = [Vault, Hosts, Agent];

    /// <summary>The code of the one answer for "this person cannot be served by JulOS now": not signed in through JulOS, or JulOS not connected. The text tells where to connect.</summary>
    public const string Missing = "julos.missing", NoVaultRight = "julos.scope";

    public async ValueTask<Result<JulOsAccess>> OpenAsync(Guid userId, CancellationToken ct)
    {
        var sub = (await data.Read.QueryAsync("select hub_sub from users where id = $1", r => r.IsDBNull(0) ? null : r.GetString(0), ct, userId)).FirstOrDefault();
        if (string.IsNullOrWhiteSpace(sub)) return Fail(Missing);
        // the one connection of kind "hub" is JulOS: its origin is known from the stored row, its key and granted rights come from AppConnections
        var hub = (await data.Read.QueryAsync(AppConnectionStore.HubSql, AppConnectionStore.Read, ct)).FirstOrDefault();
        if (hub is null) return Fail(Missing);
        return From(sub, await connections.GetAsync(hub.Origin, ct));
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
