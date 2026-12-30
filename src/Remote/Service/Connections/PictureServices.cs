using Base.Accounts;
using Base.Core;
using Base.Data;
using Base.Service;
using Remote.Integrations.JulOs;

namespace Remote.Connections;

/// <summary>A still of a session as its page sends it: the connection and the bytes of a small WebP or JPEG (Base64).</summary>
public sealed record PictureInput(Guid Connection, string Data);

/// <summary>Whether the still was kept; false when the person switched the pictures off (the page then stops sending).</summary>
public sealed record PictureKept(bool Kept);

/// <summary>What the start page needs beside the list: the connections the person opened (latest first, with the time) and those that have a still (with the time it was taken, for its address).</summary>
public sealed record StartFacts(IReadOnlyList<(Guid Id, DateTimeOffset At)> Opened, IReadOnlyDictionary<Guid, long> Pictures);

/// <summary>Keeps the last still of a session the person looks at (<see cref="LastPictures"/>). It shows what was on a screen, so it is never a tool.</summary>
[ServiceEndpoint("POST", "/api/remote/picture", MaxBody = 90 * 1024)]
[NoTool("it holds what was on a screen of the person (TOOL-04)")]
public sealed class SavePicture(RowSecret secrets) : Service<PictureInput, PictureKept>
{
    public override ServiceInfo Info => new(Op.Write, RemotePermissions.Use) { Secret = true };

    private static byte[]? Read(string? data)
    {
        if (string.IsNullOrEmpty(data) || data.Length > (LastPictures.MaxBytes + 2) / 3 * 4) return null;
        var bytes = new byte[data.Length * 3 / 4];
        if (!Convert.TryFromBase64String(data, bytes, out var written) || written > LastPictures.MaxBytes) return null;
        Array.Resize(ref bytes, written);
        return LastPictures.TypeOf(bytes) is null ? null : bytes;
    }

    protected override Error? Validate(PictureInput input)
    {
        var v = new Validator();
        if (input.Connection == Guid.Empty) v.Fail("connection", Validator.Required);
        if (Read(input.Data) is null) v.Fail("data", Validator.NotValid);
        return v.Error;
    }

    protected override async ValueTask<Result<PictureKept>> Run(Call<PictureInput> c) =>
        new PictureKept(await LastPictures.SaveAsync(c.Tx, secrets, c.UserId, c.In.Connection, Read(c.In.Data)!, c.Ct));
}

/// <summary>When the person opened their connections and which have a still.</summary>
[NoTool("it tells what the person connects to (TOOL-04)")]
public sealed class ReadStartFacts : Service<None, StartFacts>
{
    public override ServiceInfo Info => new(Op.Read, RemotePermissions.Use);

    protected override async ValueTask<Result<StartFacts>> Run(Call<None> c)
    {
        var rows = await c.Sql.QueryAsync(
            "select connection_id, u.opened_at, p.taken_at from (select connection_id, opened_at from last_used where user_id = $1) u full join (select connection_id, taken_at from last_pictures where user_id = $1) p using (connection_id) order by u.opened_at desc nulls last",
            static r => (Id: r.GetGuid(0), At: r.IsDBNull(1) ? (DateTimeOffset?)null : r.GetFieldValue<DateTimeOffset>(1), Taken: r.IsDBNull(2) ? (DateTimeOffset?)null : r.GetFieldValue<DateTimeOffset>(2)), c.Ct, c.UserId);
        return new StartFacts([.. rows.Where(r => r.At is not null).Select(r => (r.Id, r.At!.Value))], rows.Where(r => r.Taken is not null).ToDictionary(r => r.Id, r => r.Taken!.Value.ToUnixTimeSeconds()));
    }
}

/// <summary>Whether the person keeps the pictures.</summary>
public sealed record PictureChoice(bool Keep);

[NoTool("a setting of the person's own screen (TOOL-04)")]
public sealed class ReadPictureChoice : Service<None, PictureChoice>
{
    public override ServiceInfo Info => new(Op.Read, RemotePermissions.Use);

    protected override async ValueTask<Result<PictureChoice>> Run(Call<None> c) =>
        new PictureChoice((await c.Sql.QueryAsync("select 1 from picture_off where user_id = $1", static r => r.GetInt32(0), c.Ct, c.UserId)).Count == 0);
}

/// <summary>Switches the pictures on or off; off deletes every picture of the person.</summary>
[NoTool("a setting of the person's own screen (TOOL-04)")]
public sealed class SavePictureChoice : Service<PictureChoice, None>
{
    public override ServiceInfo Info => new(Op.Write, RemotePermissions.Use);

    protected override async ValueTask<Result<None>> Run(Call<PictureChoice> c)
    {
        if (c.In.Keep) await c.Tx.ExecAsync("delete from picture_off where user_id = $1", c.Ct, c.UserId);
        else
        {
            await c.Tx.ExecAsync("insert into picture_off (user_id) values ($1) on conflict do nothing", c.Ct, c.UserId);
            await c.Tx.ExecAsync("delete from last_pictures where user_id = $1", c.Ct, c.UserId);
        }
        return default(None);
    }
}

/// <summary>One machine of the list that the name in the session's bar opens: what draws its tile, never an address or a login. <c>Picture</c> is the time of its still (part of its address), 0 for none.</summary>
public sealed record MachineTile(Guid Id, string Name, string Kind, int Colour, string Label, long Picture);

public sealed record MachineTiles(IReadOnlyList<MachineTile> Machines);

/// <summary>The person's machines for the switch in the bar of a session: the one opened last first, at most eight.</summary>
[ServiceEndpoint("GET", "/api/remote/machines")]
[NoTool("it tells what the person connects to (TOOL-04)")]
public sealed class ListMachineTiles(IJulOsLink link, ConnectionBook book, DataSources data) : Service<None, MachineTiles>
{
    private const int Shown = 8;

    public override ServiceInfo Info => new(Op.Execute, RemotePermissions.Use) { ReadsOnly = true };

    protected override async ValueTask<Result<MachineTiles>> Run(Call<None> c)
    {
        var access = await link.OpenAsync(c.UserId, c.Ct);
        if (!access.Ok) return access.Error!;
        var list = await book.ListAsync(access.Value, c.Ct);
        if (!list.Ok) return list.Error!;
        var opened = await LastUsed.ListAsync(data, c.UserId, c.Ct);
        var taken = (await data.Read.QueryAsync("select connection_id, taken_at from last_pictures where user_id = $1", static r => (Id: r.GetGuid(0), At: r.GetFieldValue<DateTimeOffset>(1)), c.Ct, c.UserId))
            .ToDictionary(r => r.Id, r => r.At.ToUnixTimeSeconds());
        var rank = opened.Select((id, i) => (id, i)).ToDictionary(x => x.id, x => x.i);
        return new MachineTiles([.. list.Value.Connections.Where(r => !r.Quick).OrderBy(r => rank.GetValueOrDefault(r.Connection.Id, int.MaxValue)).Take(Shown)
            .Select(r => new MachineTile(r.Connection.Id, r.Connection.Name, r.Connection.Kind, ConnectionMark.ColourOf(r.Connection), ConnectionMark.LabelOf(r.Connection), taken.GetValueOrDefault(r.Connection.Id)))]);
    }
}
