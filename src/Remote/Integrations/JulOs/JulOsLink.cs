using Base.Accounts;
using Base.Core;
using Base.Data;

namespace Remote.Integrations.JulOs;

/// <summary>
/// Finds what a call to JulOS needs for one person: the connection this app made to JulOS (<c>/settings/connect</c>, as another app, with the rights <c>vault</c>, <c>hosts</c> and <c>agent</c>; its key is sealed in the base's
/// <see cref="AppConnectionStore"/> and opened by <see cref="AppConnections"/>) and the <c>sub</c> JulOS gave the person at sign-in (<c>users.hub_sub</c>). An execute service, so it reads on its own connection.
/// </summary>
public sealed class JulOsLink(DataSources data, AppConnections connections) : IJulOsLink
{
    public const string Vault = "vault", Hosts = "hosts", Agent = "agent";

    /// <summary>The code of the one answer for "this person cannot be served by JulOS now": not signed in through JulOS, or JulOS not connected. The text tells where to connect.</summary>
    public const string Missing = "julos.missing", NoVaultRight = "julos.scope";

    public async ValueTask<Result<JulOsAccess>> OpenAsync(Guid userId, CancellationToken ct)
    {
        var sub = (await data.Read.QueryAsync("select hub_sub from users where id = $1", r => r.IsDBNull(0) ? null : r.GetString(0), ct, userId)).FirstOrDefault();
        if (string.IsNullOrWhiteSpace(sub)) return Fail(Missing);
        // the newest connection to another app that holds the right "vault" is JulOS (the page of the connections lists them newest first)
        var rows = await data.Read.QueryAsync(AppConnectionStore.ListSql, AppConnectionStore.Read, ct);
        foreach (var row in rows.Where(r => r.Kind == ConnectionKind.App && r.Scopes.Contains(Vault, StringComparer.Ordinal)))
            if (await connections.GetAsync(row.Origin, ct) is { } connection) return From(sub, connection);
        return Fail(rows.Any(r => r.Kind == ConnectionKind.App) ? NoVaultRight : Missing);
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
