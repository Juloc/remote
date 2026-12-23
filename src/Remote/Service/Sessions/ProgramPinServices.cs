using Base.Core;
using Base.Service;
using Remote.Connections;

namespace Remote.Sessions;

/// <summary>Which connection's pins are asked for.</summary>
public sealed record ProgramPinsQuery(Guid Connection);

/// <summary>All pinned programs of one connection, in the order of the bar.</summary>
public sealed record ProgramPinList(Guid Connection, string[] Programs);

public sealed record ProgramPins(IReadOnlyList<string> Programs);

internal static class ProgramPinRules
{
    /// <summary>Per connection; the page has the same number (bar-logic.js).</summary>
    public const int Max = 20;

    /// <summary>Per person over all connections, so made-up connection ids cannot fill the table.</summary>
    public const int MaxPerPerson = 1000;

    /// <summary>A program id is one the launch door would take (<see cref="AgentPaths"/>): the same rule, asked there.</summary>
    public static bool ValidProgram(string? id) => id is not null && AgentPaths.Build(new AgentCallBody(Guid.Empty, "launch", App: id)) is not null;
}

/// <summary>The person's pinned programs of one connection. A row names its owner, so another person's connection id gives nothing.</summary>
[ServiceEndpoint("GET", "/api/remote/program-pins")]
[NoTool("it tells what the person runs on their machines (TOOL-04)")]
public sealed class ListProgramPins : Service<ProgramPinsQuery, ProgramPins>
{
    public override ServiceInfo Info => new(Op.Read, RemotePermissions.Use);

    protected override Error? Validate(ProgramPinsQuery input)
    {
        var v = new Validator();
        if (input.Connection == Guid.Empty) v.Fail("connection", Validator.Required);
        return v.Error;
    }

    protected override async ValueTask<Result<ProgramPins>> Run(Call<ProgramPinsQuery> c) =>
        new ProgramPins(await c.Sql.QueryAsync("select program from program_pins where user_id = $1 and connection_id = $2 order by position",
            r => r.GetString(0), c.Ct, c.UserId, c.In.Connection));
}

/// <summary>Puts the pinned programs of one connection: pin, unpin and a new order are all one list.</summary>
[ServiceEndpoint("POST", "/api/remote/program-pins", MaxBody = 16 * 1024)]
[NoTool("it changes the person's own bar (TOOL-04)")]
public sealed class SaveProgramPins : Service<ProgramPinList, None>
{
    public override ServiceInfo Info => new(Op.Write, RemotePermissions.Use);

    protected override Error? Validate(ProgramPinList input)
    {
        var v = new Validator();
        if (input.Connection == Guid.Empty) v.Fail("connection", Validator.Required);
        if (input.Programs is null) v.Fail("programs", Validator.Required);
        else if (input.Programs.Length > ProgramPinRules.Max || !input.Programs.All(ProgramPinRules.ValidProgram) || input.Programs.Distinct(StringComparer.Ordinal).Count() != input.Programs.Length)
            v.Fail("programs", Validator.NotValid);
        return v.Error;
    }

    protected override async ValueTask<Result<None>> Run(Call<ProgramPinList> c)
    {
        // one change of a person's pins at a time: the limit is counted and written together
        await c.Tx.ExecAsync("select pg_advisory_xact_lock(hashtextextended('program_pins:' || $1::text, 0))", c.Ct, c.UserId);
        var others = await c.Tx.QueryAsync("select count(*)::int from program_pins where user_id = $1 and connection_id <> $2", r => r.GetInt32(0), c.Ct, c.UserId, c.In.Connection);
        if (others[0] + c.In.Programs.Length > ProgramPinRules.MaxPerPerson) return Error.Conflict("pins.full", "There is no room for another pinned program.");
        await c.Tx.ExecAsync("delete from program_pins where user_id = $1 and connection_id = $2", c.Ct, c.UserId, c.In.Connection);
        if (c.In.Programs.Length > 0)
            await c.Tx.ExecAsync("insert into program_pins (user_id, connection_id, program, position) select $1, $2, p.program, p.position::int from unnest($3) with ordinality as p(program, position)",
                c.Ct, c.UserId, c.In.Connection, c.In.Programs);
        return default(None);
    }
}
