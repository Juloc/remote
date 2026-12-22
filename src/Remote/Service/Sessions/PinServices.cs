using System.Text;
using Base.Accounts;
using Base.Core;
using Base.Service;
using Base.Web;
using Remote.Connections;

namespace Remote.Sessions;

/// <summary>A pinned text; <c>Text</c> is null when the stored value cannot be opened here (it can still be removed).</summary>
public sealed record Pin(Guid Id, string? Text);

public sealed record PinsReply(IReadOnlyList<Pin> Items);

public sealed record NewPin(string Text);

public sealed record PinId(Guid Id);

/// <summary>All the person's pins in their new order.</summary>
public sealed record PinOrder(Guid[] Ids);

internal static class Pins
{
    public const int Max = 100, MaxBytes = 8 * 1024;

    /// <summary>The person is part of what the value is bound to: a row given to another person in the database does not open for them.</summary>
    public static string Bind(Guid user) => $"clip_pins.body:{user:D}";

    /// <summary>One change of a person's pins at a time: the limit and the positions are read and written together.</summary>
    public const string Lock = "select pg_advisory_xact_lock(hashtextextended('clip_pins:' || $1::text, 0))";

    public static (string Text, Error? Error) Check(string? text)
    {
        var v = new Validator();
        var clean = v.Text("text", text, MaxBytes, multiline: true);
        if (Encoding.UTF8.GetByteCount(clean) > MaxBytes) v.Fail("text", Validator.TooLong);
        return (clean, v.Error);
    }
}

/// <summary>The person's pinned texts (docs/DECISIONS.md 39). They may be private, so the answer counts as a secret.</summary>
[ServiceEndpoint("GET", "/api/remote/pins")]
[NoTool("pinned texts are private texts of the person (TOOL-04)")]
public sealed class ListPins(RowSecret secrets) : Service<None, PinsReply>
{
    public override ServiceInfo Info => new(Op.Read, RemotePermissions.Use) { Secret = true };

    protected override async ValueTask<Result<PinsReply>> Run(Call<None> c)
    {
        var bind = Pins.Bind(c.UserId);
        var rows = await c.Sql.QueryAsync("select id, body from clip_pins where user_id = $1 order by position, id",
            r => new Pin(r.GetGuid(0), secrets.Open(bind, r.GetGuid(0), r.GetString(1))), c.Ct, c.UserId);
        return new PinsReply(rows);
    }
}

/// <summary>Pins a text at the end of the person's list; at most <see cref="Pins.Max"/>.</summary>
[ServiceEndpoint("POST", "/api/remote/pins")]
[NoTool("pinned texts are private texts of the person (TOOL-04)")]
public sealed class AddPin(RowSecret secrets) : Service<NewPin, Pin>
{
    public override ServiceInfo Info => new(Op.Write, RemotePermissions.Use) { Secret = true };

    protected override Error? Validate(NewPin input) => Pins.Check(input.Text).Error;

    protected override async ValueTask<Result<Pin>> Run(Call<NewPin> c)
    {
        var text = Pins.Check(c.In.Text).Text;
        await c.Tx.ExecAsync(Pins.Lock, c.Ct, c.UserId);
        var count = await c.Tx.QueryAsync("select count(*)::int from clip_pins where user_id = $1", r => r.GetInt32(0), c.Ct, c.UserId);
        if (count[0] >= Pins.Max) return Error.Conflict("pins.full", "There is no room for another pinned text.");
        var id = Ids.New();
        await c.Tx.ExecAsync("insert into clip_pins (id, user_id, body, position) select $1, $2, $3, coalesce(max(position), 0) + 1 from clip_pins where user_id = $2",
            c.Ct, id, c.UserId, secrets.Seal(Pins.Bind(c.UserId), id, text));
        return new Pin(id, text);
    }
}

/// <summary>Removes one of the person's pins.</summary>
[ServiceEndpoint("POST", "/api/remote/pins/remove")]
[NoTool("pinned texts are private texts of the person (TOOL-04)")]
public sealed class RemovePin : Service<PinId, None>
{
    public override ServiceInfo Info => new(Op.Write, RemotePermissions.Use);

    protected override async ValueTask<Result<None>> Run(Call<PinId> c) =>
        await c.Tx.ExecAsync("delete from clip_pins where user_id = $1 and id = $2", c.Ct, c.UserId, c.In.Id) > 0
            ? default(None)
            : Error.NotFound("pins.not_found", "This pinned text is not there.");
}

/// <summary>Puts the person's pins in a new order; the list must name each of them once, else nothing changes.</summary>
[ServiceEndpoint("POST", "/api/remote/pins/order")]
[NoTool("pinned texts are private texts of the person (TOOL-04)")]
public sealed class ReorderPins : Service<PinOrder, None>
{
    public override ServiceInfo Info => new(Op.Write, RemotePermissions.Use);

    protected override Error? Validate(PinOrder input)
    {
        var v = new Validator();
        if (input.Ids is null) v.Fail("ids", Validator.Required);
        else if (input.Ids.Length > Pins.Max || input.Ids.Distinct().Count() != input.Ids.Length) v.Fail("ids", Validator.NotValid);
        return v.Error;
    }

    protected override async ValueTask<Result<None>> Run(Call<PinOrder> c)
    {
        await c.Tx.ExecAsync(Pins.Lock, c.Ct, c.UserId);
        var mine = await c.Tx.QueryAsync("select id from clip_pins where user_id = $1", r => r.GetGuid(0), c.Ct, c.UserId);
        if (!mine.ToHashSet().SetEquals(c.In.Ids)) return Error.Conflict("pins.changed", "The pinned texts have changed in the meantime.");
        await c.Tx.ExecAsync("update clip_pins set position = array_position($2, id) where user_id = $1", c.Ct, c.UserId, c.In.Ids);
        return default(None);
    }
}
