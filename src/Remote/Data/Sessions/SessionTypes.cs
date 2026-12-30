using Base.Core;

namespace Remote.Sessions;

/// <summary>
/// What the page of a session sends to open it (<c>POST /api/remote/ticket</c>): the connection by id, the size of the window, a login typed now (a connection that asks each time, or a retry after a refusal), and what the
/// person confirmed after a warning (<see cref="AcceptHostKey"/>, <see cref="AcceptCert"/>: exactly the fingerprint the warning showed; <see cref="ForgetCert"/>: the remembered certificate to forget, likewise), and the speed level this device chose (<see cref="Quality"/>, only its effect on the connect). Nothing here says where the connection goes or how to log in: that is read from the vault on the server.
/// </summary>
public sealed record TicketBody(Guid Connection, string? Password = null, string? Username = null, string? Domain = null, int? Width = null, int? Height = null, int? Cols = null, int? Rows = null,
    string? Sid = null, string? AcceptHostKey = null, string? AcceptCert = null, int? Tab = null, string? Quality = null, string? ForgetCert = null)
{
    public Error? Check()
    {
        var v = new Validator();
        if (Connection == Guid.Empty) v.Fail("connection", Validator.Required);
        if (Password is { Length: > ConnectionRulesLimits.MaxPassword }) v.Fail("password", Validator.TooLong);
        if (!ValidLoginPart(Username)) v.Fail("username", Validator.NotValid);
        if (!ValidLoginPart(Domain)) v.Fail("domain", Validator.NotValid);
        if (AcceptHostKey is { } a && !Connections.ConnectionRules.Fingerprint().IsMatch(a)) v.Fail("acceptHostKey", Validator.NotValid);
        if (AcceptCert is { } b && !Connections.ConnectionRules.Fingerprint().IsMatch(b)) v.Fail("acceptCert", Validator.NotValid);
        if (ForgetCert is { } f && !Connections.ConnectionRules.Fingerprint().IsMatch(f)) v.Fail("forgetCert", Validator.NotValid);
        if (Quality is not null && !Integrations.Display.StreamQualityPolicy.Ids.Contains(Quality)) v.Fail("quality", Validator.NotValid);
        return v.Error;
    }

    /// <summary>A user or domain typed in the login: at most 256 characters, no control characters (null: not given).</summary>
    internal static bool ValidLoginPart(string? value) => value is null || (value.Length <= 256 && !value.Any(char.IsControl));
}

/// <summary>The limit of a typed password, as the connection's own (<see cref="Connections.ConnectionRules.MaxPassword"/>).</summary>
internal static class ConnectionRulesLimits
{
    public const int MaxPassword = Connections.ConnectionRules.MaxPassword;
}

/// <summary>
/// The answer that goes to the browser: the one-time ticket for the WebSocket and what the page needs to draw (kind, size, the way the layout chooses keys, whether a drive is shared). <b>No secret and no address of the target</b>: the login
/// stays in the ticket on the server.
/// </summary>
public sealed record TicketReply(string Ticket, string Kind, int Width, int Height, string Engine = "stream", string? Drive = null, string? Layout = null);

/// <summary>The query of the list of kept sessions: the connection (a Guid as text, checked in <see cref="Check"/>).</summary>
public sealed record KeptQuery(string? Conn = null)
{
    public Guid? Id => Guid.TryParse(Conn, out var id) ? id : null;

    public Error? Check() => Id is null ? Error.Invalid("session.no_connection", "The connection is missing.") : null;
}

/// <summary>One kept session as the list shows it: never a host, an address, a login or a token (only the public handle).</summary>
public sealed record KeptItem(string Id, string Name, DateTimeOffset Since, DateTimeOffset? UnwatchedSince, string Device, bool Own);

public sealed record KeptList(KeptItem[] Sessions);

/// <summary>Takes or ends a kept session by its public handle; <see cref="Confirm"/> is the person's yes to taking a session that is watched elsewhere.</summary>
public sealed record KeptIdInput(string? Id, bool Confirm = false)
{
    public Error? Check() => Id is { Length: > 0 and <= 64 } ? null : Error.NotFound("session.gone", "This session does not exist any more.");
}

public sealed record KeptTicket(string Ticket, string? Layout = null, string? Drive = null);

/// <summary>
/// What the page asks of the agent of the machine a connection belongs to (<c>POST /api/remote/agent</c>), by name and never by path: the server builds the path from a short list (<see cref="AgentPaths"/>).
/// <see cref="Id"/> is the number of a window (activate, minimize, close), <see cref="App"/> the id of a program (launch), <see cref="Mode"/> "apps" or "desktop".
/// </summary>
public sealed record AgentCallBody(Guid Connection, string? Op = null, string? Id = null, bool? Maximize = null, string? App = null, string? Mode = null)
{
    public Error? Check()
    {
        var v = new Validator();
        if (Connection == Guid.Empty) v.Fail("connection", Validator.Required);
        if (Op is null || !AgentPaths.Ops.Contains(Op)) v.Fail("op", Validator.NotValid);
        else if (AgentPaths.Build(this) is null) v.Fail(Op is "launch" ? "app" : Op is "mode" ? "mode" : "id", Validator.NotValid);
        return v.Error;
    }
}

/// <summary>The agent's answer for the page: <see cref="Available"/> false when the machine has no agent or it is not connected (the page hides the window bar); <see cref="Body"/> is the agent's JSON, cleaned.</summary>
public sealed record AgentAnswer(bool Available, string? Body = null);
