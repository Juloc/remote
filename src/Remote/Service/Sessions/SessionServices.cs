using Base.Core;
using Base.Data;
using Base.Service;
using Remote.Connections;
using Remote.Integrations;
using Remote.Integrations.Display;
using Remote.Integrations.JulOs;

namespace Remote.Sessions;

/// <summary>
/// Opens a session: reads the connection with its login from the vault (only here, on the server), makes the one-time ticket and tells the browser the ticket and what to draw with. The login goes into the ticket in the server's memory and nowhere else:
/// the answer holds none (<see cref="TicketReply"/>). The ticket is bound to the person and to the session of the browser that asked, and lives 30 seconds. An Execute service: the data is in JulOS (a page of its own is not asked, so no budget).
/// </summary>
[ServiceEndpoint("POST", "/api/remote/ticket", MaxBody = 4096)]
[NoTool("it opens a login of the person (TOOL-04)")]
public sealed class OpenSession(IJulOsLink link, ConnectionBook book, SessionPlanner planner, SessionSettings settings, SessionRegistry registry, DataSources data) : Service<TicketBody, TicketReply>
{
    public override ServiceInfo Info => new(Op.Execute, RemotePermissions.Use) { Secret = true };

    protected override Error? Validate(TicketBody input) => input.Check();

    protected override async ValueTask<Result<TicketReply>> Run(Call<TicketBody> c)
    {
        var access = await link.OpenAsync(c.UserId, c.Ct);
        if (!access.Ok) return access.Error!;
        var stored = await book.OpenAsync(access.Value, c.In.Connection, c.Ct);
        if (!stored.Ok) return stored.Error!;
        var host = await book.AddressOfAsync(access.Value, stored.Value.Connection, c.Ct);
        if (!host.Ok) return host.Error!;
        var limits = await settings.ForAsync(host.Value, stored.Value.Connection is { Address.Length: 0, HostId: not null }, c.Ct);
        // the number of open sessions of the person is a limit of the app (the registry holds the real one when the socket opens); asking here tells the page at once and with a text
        var slot = SessionRegistry.SlotOf(c.UserId, stored.Value.Connection.Id, c.In.Sid);
        if (!registry.CanOpen(c.UserId, slot)) return new Error(ErrorKind.TooMany, SessionPlanner.TooManyOpen, "Too many sessions are open.", RetryAfter: 5);
        // The one path to a target, for a saved and a quick connection alike (both come out of book.OpenAsync): a guard of the target (decision 24, from the base) belongs here, before the plan, and covers both.
        var planned = planner.Plan(c.Caller, c.Client, stored.Value, host.Value, c.In, limits);
        // for "Last used" of the list; a quick connection is in no list
        if (planned.Ok && !book.IsQuick(access.Value, c.In.Connection)) await LastUsed.TouchAsync(data, c.UserId, c.In.Connection, c.Ct);
        return planned;
    }
}

/// <summary>The kept sessions of the person for one connection (a reload takes its own back). Only the person's own: an unknown handle and a foreign one answer alike. No host, address, login or token.</summary>
[ServiceEndpoint("GET", "/api/remote/kept")]
[NoTool("it lists open logins of the person (TOOL-04)")]
public sealed class ListKept(ScreenRelay relay) : Service<KeptQuery, KeptList>
{
    public override ServiceInfo Info => new(Op.Execute, RemotePermissions.Use) { ReadsOnly = true };

    protected override Error? Validate(KeptQuery input) => input.Check();

    protected override ValueTask<Result<KeptList>> Run(Call<KeptQuery> c)
    {
        var mine = c.Caller.SessionId;
        var list = relay.ListKept(c.UserId, c.In.Id!.Value).Select(k => new KeptItem(k.Handle, k.Name, k.Since, k.UnwatchedSince, k.Device, k.AppSession == mine)).ToArray();
        return ValueTask.FromResult<Result<KeptList>>(new KeptList(list));
    }
}

/// <summary>
/// Takes a kept session: a one-time ticket (20 seconds) for this person and exactly this session of the app; the WebSocket takes only the ticket. A session that is watched elsewhere is taken only with <c>confirm</c>
/// (<see cref="KeptTakeRule"/>). Unknown, expired and foreign sessions give the same answer.
/// </summary>
[ServiceEndpoint("POST", "/api/remote/kept/take", MaxBody = 1024)]
[NoTool("it takes over an open login of the person (TOOL-04)")]
public sealed class TakeKept(ScreenRelay relay, ScreenTickets tickets, ILogger<TakeKept> log) : Service<KeptIdInput, KeptTicket>
{
    private static readonly Error Gone = Error.NotFound("session.gone", "This session does not exist any more.");

    public override ServiceInfo Info => new(Op.Execute, RemotePermissions.Use);

    protected override Error? Validate(KeptIdInput input) => input.Check();

    protected override ValueTask<Result<KeptTicket>> Run(Call<KeptIdInput> c)
    {
        var kept = relay.FindKept(c.UserId, c.In.Id!);
        if (kept is null || !KeptTakeRule.Allows(c.Caller.SessionId, kept, c.In.Confirm)) return ValueTask.FromResult<Result<KeptTicket>>(Gone);
        var ticket = tickets.CreateKept(c.UserId, new KeptTake(kept.Handle, c.Caller.SessionId));
        if (ticket is null) return ValueTask.FromResult<Result<KeptTicket>>(Error.Conflict(SessionPlanner.TooManyOpen, "Too many open connections."));
        // a take from another device is told in the log (the name of the connection and the device, no handle, no address)
        if (kept.AppSession != Guid.Empty && kept.AppSession != c.Caller.SessionId) log.LogInformation("A kept session was taken from another device: {Device}", DeviceLabel.From(c.Client.UserAgent));
        return ValueTask.FromResult<Result<KeptTicket>>(new KeptTicket(ticket, kept.Layout, kept.Drive));
    }
}

/// <summary>Ends a kept session. Always the same answer, also when it was not there any more or is not the person's.</summary>
[ServiceEndpoint("POST", "/api/remote/kept/end", MaxBody = 1024)]
[NoTool("it ends an open login of the person (TOOL-04)")]
public sealed class EndKept(ScreenRelay relay) : Service<KeptIdInput, None>
{
    public override ServiceInfo Info => new(Op.Execute, RemotePermissions.Use);

    protected override Error? Validate(KeptIdInput input) => input.Check();

    protected override async ValueTask<Result<None>> Run(Call<KeptIdInput> c)
    {
        await relay.EndKeptAsync(c.UserId, c.In.Id!);
        return new None();
    }
}
