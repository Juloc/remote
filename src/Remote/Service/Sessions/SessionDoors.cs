using System.Net.WebSockets;
using Base.Accounts;
using Base.Core;
using Base.Service;
using Base.Web;
using Remote.Connections;
using Remote.Integrations;
using Remote.Integrations.Display;
using Remote.Integrations.Ssh;

namespace Remote.Sessions;

/// <summary>
/// The three doors of a session that are neither a page nor a service with a JSON answer: the two WebSockets (the picture and the terminal) and the download from the clipboard of the remote machine. Each is on the one list of raw doors
/// (<c>BaseAppOptions.RawDoors</c>, SEC-03) with the proof it answers by: the session cookie, an Origin of this host (a WebSocket) or a same-origin fetch (a download), the permission <c>remote.use</c>, and for a socket the one-time ticket that
/// was made for this person and exactly this session of the app (<see cref="Tickets{T}.Take"/>). A ticket is spent by the first try, right or wrong. Moved from JulOS (<c>RemoteEndpoints</c>), the quick connect and the audit are left out.
/// </summary>
public static class SessionDoors
{
    public const string ScreenPath = "/api/remote/screen", SshPath = "/api/remote/ssh", ClipPath = "/api/remote/clip", SftpPath = "/api/remote/sftp";
    public const string ClipPattern = ClipPath + "/{ticket}", SftpPattern = SftpPath + "/{id}"; // a plain route value (base RawDoors allows no constraint); the Guid binding refuses anything else with 400

    /// <summary>What the app declares in its definition: the same three, with their proof.</summary>
    public static IReadOnlyList<RawDoor> Raw { get; } =
    [
        new("GET", ScreenPath, DoorProof.Session),
        new("GET", SshPath, DoorProof.Session),
        new("GET", ClipPattern, DoorProof.Session),
        new("GET", SftpPattern, DoorProof.Session),
    ];

    public static void Map(IEndpointRouteBuilder app)
    {
        app.MapGet(ScreenPath, ScreenAsync).ExcludeFromDescription();
        app.MapGet(SshPath, SshAsync).ExcludeFromDescription();
        app.MapGet(ClipPattern, ClipAsync).ExcludeFromDescription();
        app.MapGet(SftpPattern, SftpAsync).ExcludeFromDescription();
    }

    private static readonly Error Refused = Error.Forbidden("request.refused", "Request refused.");
    private static readonly Error NoTicket = Error.Forbidden("session.ticket", "The ticket is not valid or has run out.");

    /// <summary>The checks every door has in common, before anything is read: the headers (a browser's own, <paramref name="socket"/> doors also the Origin), the session and the permission. Null: the answer is written.</summary>
    private static async Task<(RequestScope Scope, Caller Caller)?> EnterAsync(HttpContext ctx, bool socket)
    {
        SecurityHeaders.Apply(ctx);
        ctx.Response.Headers.CacheControl = "no-store";
        var request = ctx.Request;
        if (!RequestChecks.FetchSiteOk(request) || (socket && !RequestChecks.SameOrigin(request))) { await HttpErrors.WriteAsync(ctx, Refused); return null; }
        var scope = ctx.RequestServices.GetRequiredService<RequestScope>();
        scope.Enter();
        scope.SetClient(ctx.RequestServices.GetRequiredService<IClientReader>().Read(ctx));
        var caller = await scope.ResolveCallerAsync(request.Cookies[Cookies.SessionName(ctx.RequestServices.GetRequiredService<AppId>(), request.IsHttps)], ctx.RequestAborted);
        if (caller is null) { await HttpErrors.WriteAsync(ctx, Error.Unauthorized()); return null; }
        if (!scope.Allows(RemotePermissions.Use)) { await HttpErrors.WriteAsync(ctx, Error.Forbidden()); return null; }
        return (scope, caller);
    }

    private static async Task ScreenAsync(HttpContext ctx)
    {
        if (!ctx.WebSockets.IsWebSocketRequest) { await HttpErrors.WriteAsync(ctx, Error.Invalid("session.websocket", "A WebSocket is expected.")); return; }
        if (await EnterAsync(ctx, socket: true) is not var (scope, caller)) return;
        var tickets = ctx.RequestServices.GetRequiredService<ScreenTickets>();
        var relay = ctx.RequestServices.GetRequiredService<ScreenRelay>();
        // either a ticket (a new session) or the token of a kept session (a resume after a break: no password needed, the token belongs to exactly this person, holds only while the session waits and cannot be guessed)
        var query = ctx.Request.Query;
        var resume = query["resume"].ToString();
        ScreenTarget? target = null;
        string? takeHandle = null;
        if (resume.Length is 0 or > 64)
        {
            resume = "";
            target = tickets.Redeem(query["ticket"].ToString(), caller.UserId, caller.SessionId);
            if (target is null) { await HttpErrors.WriteAsync(ctx, NoTicket); return; }
            if (target.Kept is { } take) { takeHandle = take.Handle; target = null; }
        }
        await scope.Sql.ReleaseAsync();         // the socket lives for hours: it holds no connection while it does
        using var ws = await ctx.WebSockets.AcceptWebSocketAsync();
        await relay.RunAsync(ws, target, ct => scope.CallerStillHoldsAsync(ct).AsTask(), ctx.RequestAborted, owner: caller.UserId, clientCodecs: ScreenProtocol.ParseCodecs(query["codecs"]), resume: resume, appSession: caller.SessionId, takeHandle: takeHandle,
            transferLog: ctx.RequestServices.GetRequiredService<TransferAudit>().For(caller.Name, scope.Client.Address));
    }

    private static async Task SshAsync(HttpContext ctx)
    {
        if (!ctx.WebSockets.IsWebSocketRequest) { await HttpErrors.WriteAsync(ctx, Error.Invalid("session.websocket", "A WebSocket is expected.")); return; }
        if (await EnterAsync(ctx, socket: true) is not var (scope, caller)) return;
        var target = ctx.RequestServices.GetRequiredService<SshTickets>().Take(ctx.Request.Query["ticket"].ToString(), caller.UserId, caller.SessionId);
        if (target is null) { await HttpErrors.WriteAsync(ctx, NoTicket); return; }
        await scope.Sql.ReleaseAsync();
        using var ws = await ctx.WebSockets.AcceptWebSocketAsync();
        // the step-up of an upload (AUTH-15): at every file the relay asks base whether the person confirmed it is them lately. The caller of this socket was read when it opened, so the answer comes from base's own read of the session (ReadStepUp), never from a copy.
        var stepUp = ctx.RequestServices.GetRequiredService<ReadStepUp>();
        var audit = ctx.RequestServices.GetRequiredService<TransferAudit>();
        await ctx.RequestServices.GetRequiredService<SshRelay>().RunAsync(ws, target, ct => scope.CallerStillHoldsAsync(ct).AsTask(), ctx.RequestAborted,
            uploadProof: async ct => await scope.Run(stepUp, new None(), ct) is { Ok: true, Value.Fresh: true }, transferLog: audit.For(caller.Name, scope.Client.Address));
    }

    /// <summary>
    /// The download from the clipboard of the remote machine: the server fetches the pieces from the target one after the other and writes each only when the one before has reached the browser (nothing lies on the server). A file comes as itself, a folder
    /// or several entries as a ZIP. The ticket (message 9 of the stream) holds once, 30 seconds and only for the person of the session.
    /// </summary>
    private static async Task ClipAsync(HttpContext ctx, string ticket)
    {
        if (await EnterAsync(ctx, socket: false) is not var (scope, caller)) return;
        var relay = ctx.RequestServices.GetRequiredService<ScreenRelay>();
        var download = ticket.Length is > 0 and <= 64 ? relay.Downloads.Take(ticket, caller.UserId) : null;
        if (download is null) { await HttpErrors.WriteAsync(ctx, Error.NotFound("session.download_gone", "The download is not available any more.")); return; }
        await scope.Sql.ReleaseAsync();         // the stream is paced by the browser and may run for minutes: it holds no read connection while it does
        ctx.Response.ContentType = download.IsArchive ? "application/zip" : "application/octet-stream";
        ctx.Response.Headers.ContentDisposition = ContentDisposition(download.FileName);
        ctx.Response.Headers["X-Content-Type-Options"] = "nosniff";
        if (download.Length >= 0) ctx.Response.ContentLength = download.Length;
        try { await download.RunAsync(ctx.Response.Body, ctx.RequestAborted); }
        catch (Exception e) when (e is OperationCanceledException or IOException or InvalidOperationException or ObjectDisposedException)
        {
            // data went out already: break the connection, so the browser sees a fault and does not take an incomplete archive for a whole one
            if (ctx.Response.HasStarted) { ctx.Abort(); return; }
            ctx.Response.Headers.Remove("Content-Disposition");
            ctx.Response.ContentLength = null;
            await HttpErrors.WriteAsync(ctx, new Error(ErrorKind.BadGateway, "session.download_failed", "The download is not possible."));
        }
    }

    /// <summary>
    /// The file panel of an SSH connection: <c>?op=list&amp;path=</c> lists a folder (JSON), <c>op=get</c> sends a file (with Range), <c>op=zip</c> sends a folder as a ZIP written while it is read. The person's own connection only (the vault read is
    /// the person's), the stored host key only, a path relative to what SFTP shows. Every download is written to the audit log with its direction, the connection, the number of files and the bytes, never a name or content.
    /// </summary>
    private static async Task SftpAsync(HttpContext ctx, Guid id)
    {
        if (await EnterAsync(ctx, socket: false) is not var (scope, caller)) return;
        var op = ctx.Request.Query["op"].ToString();
        var path = ctx.Request.Query["path"].ToString();
        if (op is not ("list" or "get" or "zip")) { await HttpErrors.WriteAsync(ctx, Error.Invalid("files.bad_op", "Unknown operation.")); return; }
        var files = ctx.RequestServices.GetRequiredService<SftpFiles>();
        using var place = SftpFiles.TryEnter(caller.UserId);        // a few requests at a time per person: each holds a login on the target
        if (place is null) { await HttpErrors.WriteAsync(ctx, new Error(ErrorKind.TooMany, SftpFiles.TooMany, "Too many file requests at once.", RetryAfter: 5)); return; }
        await scope.Sql.ReleaseAsync();         // the login on the target and the transfer are slow: no read connection is held meanwhile
        var opened = await files.OpenAsync(caller.UserId, id, ctx.RequestAborted);
        if (!opened.Ok) { await HttpErrors.WriteAsync(ctx, opened.Error!); return; }
        using var login = opened.Value;
        var ct = ctx.RequestAborted;
        if (op == "list")
        {
            var listing = await files.ListAsync(login, path, ct);
            if (!listing.Ok) { await HttpErrors.WriteAsync(ctx, listing.Error!); return; }
            await ctx.Response.WriteAsJsonAsync(listing.Value, ct);
            return;
        }
        var found = await files.StatAsync(login, path, ct);
        if (found is not var (abs, entry)) { await HttpErrors.WriteAsync(ctx, Error.NotFound(SftpFiles.NotFound, "Not found.")); return; }
        if (entry.IsLink) { await HttpErrors.WriteAsync(ctx, Error.Invalid(SftpFiles.BadPath, "A link is not downloaded.")); return; }
        ctx.Response.Headers["X-Content-Type-Options"] = "nosniff";
        var counter = new TransferCount();
        var finished = false;
        try
        {
            if (op == "zip")
            {
                if (!entry.IsDirectory) { await HttpErrors.WriteAsync(ctx, Error.Invalid(SftpFiles.BadPath, "This is not a folder.")); return; }
                ctx.Response.ContentType = "application/zip";
                ctx.Response.Headers.ContentDisposition = ContentDisposition(entry.Name + ".zip");
                await files.WriteZipAsync(login, abs, entry.Name, ctx.Response.Body, counter, ct);
                finished = true;
                return;
            }
            if (entry.IsDirectory) { await HttpErrors.WriteAsync(ctx, Error.Invalid(SftpFiles.BadPath, "This is a folder.")); return; }
            var answer = ByteRanges.Parse(ctx.Request.Headers.Range.ToString(), entry.Size);
            ctx.Response.Headers.AcceptRanges = "bytes";
            if (answer.Kind == RangeKind.Unsatisfiable)
            {
                ctx.Response.StatusCode = StatusCodes.Status416RangeNotSatisfiable;
                ctx.Response.Headers.ContentRange = $"bytes */{entry.Size}";
                return;
            }
            ctx.Response.ContentType = "application/octet-stream";
            ctx.Response.Headers.ContentDisposition = ContentDisposition(entry.Name);
            var (start, length) = answer.Kind == RangeKind.Single ? (answer.Ranges[0].Start, answer.Ranges[0].Length) : (0L, entry.Size);      // several ranges: the whole file (allowed by RFC 9110)
            if (answer.Kind == RangeKind.Single)
            {
                ctx.Response.StatusCode = StatusCodes.Status206PartialContent;
                ctx.Response.Headers.ContentRange = $"bytes {start}-{start + length - 1}/{entry.Size}";
            }
            ctx.Response.ContentLength = length;
            await files.CopyRangeAsync(login, abs, start, length, ctx.Response.Body, counter, ct);
            finished = counter.Bytes == length;
        }
        catch (Exception e) when (e is OperationCanceledException or IOException or InvalidOperationException or ObjectDisposedException or Renci.SshNet.Common.SshException)
        {
            if (ctx.Response.HasStarted) ctx.Abort();      // an incomplete file or archive must look like a fault, not like a whole one
            else await HttpErrors.WriteAsync(ctx, new Error(ErrorKind.BadGateway, "files.failed", "The download is not possible."));
        }
        finally
        {
            // what went out is written whether the transfer ended or was cut: direction, connection, files, bytes and the result; never a name or content
            if (counter.Files > 0 || counter.Bytes > 0)
                await ctx.RequestServices.GetRequiredService<Base.Accounts.AuditStore>().AddAsync(caller.Name, "files.download", ctx.RequestServices.GetRequiredService<IClientReader>().Read(ctx).Ip,
                    $"direction=down connection={id:D} count={counter.Files} bytes={counter.Bytes} result={(finished ? "done" : "cut")}", CancellationToken.None);
        }
    }

    /// <summary>Content-Disposition for a download: an ASCII name to fall back on and the name in UTF-8 (RFC 6266), without characters that could disturb the header.</summary>
    internal static string ContentDisposition(string name, string disposition = "attachment")
    {
        var clean = new string(name.Select(c => char.IsControl(c) || c is '"' or '\\' or '/' or ';' ? '_' : c).ToArray());
        var ascii = new string(clean.Select(c => c < 127 && c >= 32 ? c : '_').ToArray());
        return $"{disposition}; filename=\"{ascii}\"; filename*=UTF-8''{Uri.EscapeDataString(clean)}";
    }
}
