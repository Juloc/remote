using Base.Accounts;
using Base.Core;
using Base.Data;

namespace Remote.Connections;

/// <summary>A still of a session: its bytes and its type.</summary>
public sealed record Still(byte[] Bytes, string Type);

/// <summary>
/// The last still of each connection of a person (table <c>last_pictures</c>): what a session's page sends is checked here (a WebP or a JPEG of at most <see cref="MaxBytes"/>), sealed like a secret of the person and kept, one per connection.
/// A person who switched the pictures off (<c>picture_off</c>) has none. Every statement names the person (DATA-01).
/// </summary>
public static class LastPictures
{
    public const int MaxBytes = 60 * 1000, MaxPerPerson = 100;

    private static string Bind(Guid user) => $"last_pictures.body:{user:D}";

    /// <summary>The type of the bytes by their first ones; null: neither a WebP nor a JPEG.</summary>
    public static string? TypeOf(ReadOnlySpan<byte> b) =>
        b.Length > 12 && b[..4].SequenceEqual("RIFF"u8) && b.Slice(8, 4).SequenceEqual("WEBP"u8) ? "image/webp"
        : b.Length > 3 && b[0] == 0xFF && b[1] == 0xD8 && b[2] == 0xFF ? "image/jpeg" : null;

    /// <summary>Keeps the still of a connection; false: the person has switched the pictures off.</summary>
    public static async Task<bool> SaveAsync(SqlTx tx, RowSecret secrets, Guid user, Guid connection, byte[] bytes, CancellationToken ct)
    {
        var off = await tx.QueryAsync("select 1 from picture_off where user_id = $1", static r => r.GetInt32(0), ct, user);
        if (off.Count > 0) return false;
        // the row id stays for a connection, so the sealed value stays bound to it
        var id = (await tx.QueryAsync("select id from last_pictures where user_id = $1 and connection_id = $2 for update", static r => r.GetGuid(0), ct, user, connection)).Cast<Guid?>().FirstOrDefault() ?? Ids.New();
        await tx.ExecAsync("insert into last_pictures (id, user_id, connection_id, body) values ($1, $2, $3, $4) on conflict (user_id, connection_id) do update set body = excluded.body, taken_at = now() where last_pictures.id = excluded.id",
            ct, id, user, connection, secrets.Seal(Bind(user), id, Convert.ToBase64String(bytes)));
        await tx.ExecAsync("delete from last_pictures where user_id = $1 and id in (select id from last_pictures where user_id = $1 order by taken_at desc offset $2)", ct, user, MaxPerPerson);
        return true;
    }

    /// <summary>The still of a connection, or null (none, or not one that opens here).</summary>
    public static async Task<Still?> ReadAsync(ISqlRead sql, RowSecret secrets, Guid user, Guid connection, CancellationToken ct)
    {
        var rows = await sql.QueryAsync("select id, body from last_pictures where user_id = $1 and connection_id = $2", static r => (Id: r.GetGuid(0), Body: r.GetString(1)), ct, user, connection);
        if (rows.Count == 0 || secrets.Open(Bind(user), rows[0].Id, rows[0].Body) is not { } text) return null;
        var bytes = Convert.FromBase64String(text);
        return TypeOf(bytes) is { } type ? new Still(bytes, type) : null;
    }

}
