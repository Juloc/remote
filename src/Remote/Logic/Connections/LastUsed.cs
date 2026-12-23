using Base.Data;

namespace Remote.Connections;

/// <summary>When the person last opened which connection (table <c>last_used</c>). Only the person and the id of the connection are kept; every statement names the person (DATA-01) and is one statement.</summary>
public static class LastUsed
{
    /// <summary>How many connections are remembered per person; older ones go.</summary>
    public const int Kept = 50;

    /// <summary>Remembers that the person opens this connection now.</summary>
    public static async Task TouchAsync(DataSources data, Guid user, Guid connection, CancellationToken ct) =>
        await data.Write.ScalarAsync<int?>(
            "with touched as (insert into last_used (user_id, connection_id) values ($1, $2) on conflict (user_id, connection_id) do update set opened_at = now()) "
            + "delete from last_used where user_id = $1 and connection_id <> $2 and opened_at <= (select opened_at from last_used where user_id = $1 and connection_id <> $2 order by opened_at desc offset $3 limit 1) returning 1",
            ct, user, connection, Kept - 1);

    /// <summary>The ids of the connections the person opened, the latest first.</summary>
    public static async Task<IReadOnlyList<Guid>> ListAsync(DataSources data, Guid user, CancellationToken ct) =>
        await data.Read.QueryAsync("select connection_id from last_used where user_id = $1 order by opened_at desc limit $2", static r => r.GetGuid(0), ct, user, Kept);
}
