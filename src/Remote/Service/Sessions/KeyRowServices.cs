using System.Text.Json;
using Base.Core;
using Base.Data;
using Base.Service;
using Base.Web;
using Remote.Connections;

namespace Remote.Sessions;

/// <summary>
/// The person's key rows as the server has them. <c>Person</c> is the caller's own id, so a browser notices that its stored keys belong to somebody else. <c>Version</c> 0 with no <c>Value</c>: none saved. <c>Age</c> is how long ago the rows were
/// saved (milliseconds, by the server's clock, so no two clocks are compared). <c>Conflict</c>: the save named a stale version and nothing was written; the other fields are what is there now.
/// </summary>
public sealed record KeyRowsReply(Guid Person, long Version, JsonElement? Value = null, long Age = 0, bool Conflict = false);

/// <summary>The rows to keep and the version this device read (0: none was there).</summary>
public sealed record KeyRowsInput(long Version, JsonElement Value);

internal static class KeyRowsSql
{
    public const string Read = "select value::text, version, (extract(epoch from (now() - updated_at)) * 1000)::bigint from key_rows where user_id = $1";

    public static KeyRowsReply Map(Guid user, Npgsql.NpgsqlDataReader r, bool conflict)
    {
        using var value = JsonDocument.Parse(r.GetString(0));
        return new KeyRowsReply(user, r.GetInt64(1), value.RootElement.Clone(), Math.Max(0, r.GetInt64(2)), conflict);
    }
}

/// <summary>The person's own key rows (docs/DECISIONS.md 35). A key may hold a private text, so the answer counts as a secret.</summary>
[ServiceEndpoint("GET", "/api/remote/key-rows")]
[NoTool("the keys can hold private texts of the person (TOOL-04)")]
public sealed class ReadKeyRows : Service<None, KeyRowsReply>
{
    public override ServiceInfo Info => new(Op.Read, RemotePermissions.Use) { Secret = true };

    protected override async ValueTask<Result<KeyRowsReply>> Run(Call<None> c)
    {
        var rows = await c.Sql.QueryAsync(KeyRowsSql.Read, r => KeyRowsSql.Map(c.UserId, r, conflict: false), c.Ct, c.UserId);
        return rows.Count > 0 ? rows[0] : new KeyRowsReply(c.UserId, 0);
    }
}

/// <summary>Keeps the person's key rows at the version that was read; a stale version writes nothing and answers what is there now, so two devices never overwrite each other.</summary>
[ServiceEndpoint("POST", "/api/remote/key-rows", MaxBody = KeyRowsRules.MaxBytes + 4096)]
[NoTool("the keys can hold private texts of the person (TOOL-04)")]
public sealed class SaveKeyRows : Service<KeyRowsInput, KeyRowsReply>
{
    public override ServiceInfo Info => new(Op.Write, RemotePermissions.Use) { Secret = true };

    protected override Error? Validate(KeyRowsInput input) => KeyRowsRules.Check(input.Value);

    protected override async ValueTask<Result<KeyRowsReply>> Run(Call<KeyRowsInput> c)
    {
        var sql = c.In.Version == 0
            ? "insert into key_rows (user_id, value, version) values ($1, $2::text::jsonb, $3 + 1) on conflict do nothing returning version"
            : "update key_rows set value = $2::text::jsonb, version = version + 1, updated_at = now() where user_id = $1 and version = $3 returning version";
        var done = await c.Tx.QueryAsync(sql, r => r.GetInt64(0), c.Ct, c.UserId, c.In.Value.GetRawText(), c.In.Version);
        if (done.Count > 0) return new KeyRowsReply(c.UserId, done[0]);
        var now = await c.Tx.QueryAsync(KeyRowsSql.Read, r => KeyRowsSql.Map(c.UserId, r, conflict: true), c.Ct, c.UserId);
        return now.Count > 0 ? now[0] : new KeyRowsReply(c.UserId, 0, Conflict: true);
    }
}
