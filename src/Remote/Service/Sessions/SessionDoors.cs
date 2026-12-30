using Base.Accounts;
using System.Net.WebSockets;
using Base.Core;
using Base.Service;
using Base.Ui;
using Base.Web;
using Base.Web.Notifications;
using Remote.Connections;
using Remote.Integrations;
using Remote.Integrations.Display;
using Remote.Integrations.Ssh;

namespace Remote.Sessions;

/// <summary>
/// The doors of a session that are neither a page nor a service with a JSON answer: the two WebSockets (the picture and the terminal) and the download from the clipboard of the remote machine. Each is on the one list of raw doors
/// (<c>BaseAppOptions.RawDoors</c>, SEC-03) with the proof it answers by: the session cookie, an Origin of this host (a WebSocket) or a same-origin fetch (a download), the permission <c>remote.use</c>, and for a socket the one-time ticket that
/// was made for this person and exactly this session of the app (<see cref="Tickets{T}.Take"/>). A ticket is spent by the first try, right or wrong. Moved from JulOS (<c>RemoteEndpoints</c>), the quick connect and the audit are left out.
/// </summary>
public static class SessionDoors
{
    public const string ScreenPath = "/api/remote/screen", SshPath = "/api/remote/ssh", ClipPath = "/api/remote/clip", SftpPath = "/api/remote/sftp";
    public const string UploadPattern = SftpPath + "/{id}/upload";
    public const string ClipPattern = ClipPath + "/{ticket}", SftpPattern = SftpPath + "/{id}"; // a plain route value (base RawDoors allows no constraint); the Guid binding refuses anything else with 400

    /// <summary>What the app declares in its definition: the same doors, with their proof.</summary>
    public static IReadOnlyList<RawDoor> Raw { get; } =
    [
        new("GET", ScreenPath, DoorProof.Session),
        new("GET", SshPath, DoorProof.Session),
        new("GET", ClipPattern, DoorProof.Session),
        new("GET", SftpPattern, DoorProof.Session),
        new("POST", UploadPattern, DoorProof.Session),
        new("GET", PicturePattern, DoorProof.Session),
    ];

    public static void Map(IEndpointRouteBuilder app)
    {
        app.MapGet(ScreenPath, ScreenAsync).ExcludeFromDescription();
        app.MapGet(SshPath, SshAsync).ExcludeFromDescription();
        app.MapGet(ClipPattern, ClipAsync).ExcludeFromDescription();
        app.MapGet(SftpPattern, SftpAsync).ExcludeFromDescription();
        app.MapPost(UploadPattern, UploadAsync).ExcludeFromDescription();
        app.MapGet(PicturePattern, PictureAsync).ExcludeFromDescription();
    }

    /// <summary>The last still of one of the person's desktops (the start page shows it); "404" when there is none. The address holds the time it was taken, so the browser may keep it.</summary>
    public const string PicturePattern = "/api/remote/picture/{id}";

    private static async Task PictureAsync(HttpContext ctx, Guid id)
    {
        if (await EnterAsync(ctx, socket: false) is not var (scope, caller)) return;
        var still = await LastPictures.ReadAsync(scope.Sql, ctx.RequestServices.GetRequiredService<RowSecret>(), caller.UserId, id, ctx.RequestAborted);
        if (still is null) { await HttpErrors.WriteAsync(ctx, Error.NotFound()); return; }
        ctx.Response.ContentType = still.Type;
        ctx.Response.ContentLength = still.Bytes.Length;
        ctx.Response.Headers["X-Content-Type-Options"] = "nosniff";
        ctx.Response.Headers.CacheControl = "private, max-age=86400";
        await ctx.Response.Body.WriteAsync(still.Bytes, ctx.RequestAborted);
    }

    private static readonly Error Refused = Error.Forbidden("request.refused", "Request refused.");
    private static readonly Error NoTicket = Error.Forbidden("session.ticket", "The ticket is not valid or has run out.");

    /// <summary>The checks every door has in common, before anything is read: the headers (a browser's own, <paramref name="socket"/> doors also the Origin), the session and the permission. Null: the answer is written.</summary>
    private static async Task<(RequestScope Scope, Caller Caller)?> EnterAsync(HttpContext ctx, bool socket, bool writes = false)
    {
        SecurityHeaders.Apply(ctx);
        ctx.Response.Headers.CacheControl = "no-store";
        var request = ctx.Request;
        // a writing door is a script's post (SEC-04): the header a foreign page cannot send without a preflight, and an Origin of this host
        if (!RequestChecks.FetchSiteOk(request) || ((socket || writes) && !RequestChecks.SameOrigin(request)) || (writes && request.Headers[RequestChecks.Header] != "1")) { await HttpErrors.WriteAsync(ctx, Refused); return null; }
        var scope = ctx.RequestServices.GetRequiredService<RequestScope>();
        scope.Enter();
        scope.SetClient(ctx.RequestServices.GetRequiredService<IClientReader>().Read(ctx));
        var app = ctx.RequestServices.GetRequiredService<AppId>();
        // the session of a window of the desk counts too, and a renewed one goes back to the browser (as in the base's own doors)
        var cookie = Cookies.ReadSession(app, request);
        var caller = await scope.ResolveCallerAsync(cookie.Value, ctx.RequestAborted);
        if (scope.NewSessionToken is { } fresh) Cookies.WriteSession(ctx.Response, request, app, fresh, cookie.Framed);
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
        // a ticket (a new shell), the token of a kept one (a resume after a break) or a ticket that takes a kept one by its handle (as the picture's door)
        var query = ctx.Request.Query;
        var resume = query["resume"].ToString() is { Length: > 0 and <= 64 } r ? r : null;
        SshTarget? target = null;
        string? takeHandle = null;
        if (query["take"].ToString() is { Length: > 0 } take)
        {
            takeHandle = ctx.RequestServices.GetRequiredService<ScreenTickets>().Redeem(take, caller.UserId, caller.SessionId)?.Kept?.Handle;
            if (takeHandle is null) { await HttpErrors.WriteAsync(ctx, NoTicket); return; }
        }
        else if (resume is null)
        {
            target = ctx.RequestServices.GetRequiredService<SshTickets>().Take(query["ticket"].ToString(), caller.UserId, caller.SessionId);
            if (target is null) { await HttpErrors.WriteAsync(ctx, NoTicket); return; }
        }
        await scope.Sql.ReleaseAsync();
        using var ws = await ctx.WebSockets.AcceptWebSocketAsync();
        // the administrator's switch holds at every file, not only when the terminal was opened
        var relay = ctx.RequestServices.GetRequiredService<SshRelay>();
        var settings = ctx.RequestServices.GetRequiredService<SessionSettings>();
        var audit = ctx.RequestServices.GetRequiredService<TransferAudit>();
        await relay.RunAsync(ws, target, ct => scope.CallerStillHoldsAsync(ct).AsTask(), ctx.RequestAborted,
            uploadAllowed: async ct => { await settings.CurrentAsync(ct); return relay.UploadEnabled; }, transferLog: audit.For(caller.Name, scope.Client.Address),
            owner: caller.UserId, appSession: caller.SessionId, resume: resume, takeHandle: takeHandle);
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
        using var stop = Transfer(ctx, caller.UserId);
        try { await download.RunAsync(ctx.Response.Body, stop.Token); }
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
        using var stop = Transfer(ctx, caller.UserId);
        var opened = await files.OpenAsync(caller.UserId, id, ctx.RequestAborted);
        if (!opened.Ok) { await HttpErrors.WriteAsync(ctx, opened.Error!); return; }
        using var login = opened.Value;
        var ct = stop.Token;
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
        // a folder download tells the page how it went under the number the page chose (ReadZipReport)
        var reports = ctx.RequestServices.GetRequiredService<ZipReports>();
        var report = op == "zip" ? ctx.Request.Query["report"].ToString() : null;
        var reported = false;
        void Report(ZipReport now) { reports.Set(caller.UserId, report, now); reported = now.State != "running"; }
        try
        {
            if (op == "zip")
            {
                if (!entry.IsDirectory) { await HttpErrors.WriteAsync(ctx, Error.Invalid(SftpFiles.BadPath, "This is not a folder.")); return; }
                Report(new ZipReport("running"));
                ctx.Response.ContentType = "application/zip";
                ctx.Response.Headers.ContentDisposition = ContentDisposition(entry.Name + ".zip");
                var set = ctx.RequestServices.GetRequiredService<TextCatalog>().For(caller.Language, ctx.Request.Headers.AcceptLanguage);
                var words = new ZipWords(PersonTexts.Plain(set, "rs.zip.left_out"), PersonTexts.Plain(set, "rs.zip.links"));
                var outcome = await files.WriteZipAsync(login, abs, entry.Name, ctx.Response.Body, counter, ct, words);
                Report(new ZipReport("done", outcome.LeftOut, outcome.Links));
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
        catch (CopyFailed e)
        {
            // the look through the folder stops before anything goes out: a limit, or the folder itself cannot be read
            var (kind, code) = e.Code switch
            {
                CopyCodes.TooDeep => (ErrorKind.TooLarge, "files.zip_too_deep"),
                CopyCodes.TooManyEntries => (ErrorKind.TooLarge, "files.zip_too_many"),
                _ => (ErrorKind.BadGateway, "files.zip_unreadable"),
            };
            Report(new ZipReport("failed", Error: code));
            ctx.Response.Headers.Remove("Content-Disposition");
            await HttpErrors.WriteAsync(ctx, new Error(kind, code, "The folder cannot be downloaded as a whole."));
        }
        catch (Exception e) when (e is OperationCanceledException or IOException or InvalidOperationException or ObjectDisposedException or Renci.SshNet.Common.SshException)
        {
            if (op == "zip") Report(new ZipReport("failed", Error: e is OperationCanceledException && !ct.IsCancellationRequested ? "files.zip_timeout" : "files.zip_failed"));
            if (ctx.Response.HasStarted) ctx.Abort();      // an incomplete file or archive must look like a fault, not like a whole one
            else
            {
                ctx.Response.Headers.Remove("Content-Disposition");
                await HttpErrors.WriteAsync(ctx, new Error(ErrorKind.BadGateway, "files.failed", "The download is not possible."));
            }
        }
        finally
        {
            if (op == "zip" && !reported) Report(new ZipReport("failed", Error: "files.zip_failed"));

            // what went out is written whether the transfer ended or was cut: direction, connection, files, bytes and the result; never a name or content
            if (counter.Files > 0 || counter.Bytes > 0)
                await ctx.RequestServices.GetRequiredService<Base.Accounts.AuditStore>().AddAsync(caller.Name, "files.download", ctx.RequestServices.GetRequiredService<IClientReader>().Read(ctx).Ip,
                    $"direction=down connection={id:D} count={counter.Files} bytes={counter.Bytes} result={(finished ? "done" : "cut")}", CancellationToken.None);
        }
    }

    /// <summary>
    /// A file from the browser into a folder of a connection, without an open terminal: the body of the request is the file (<c>?path=</c> the folder, <c>name=</c>, <c>conflict=</c>). The administrator's switch of the terminal upload and the size
    /// limit are checked before the body is read; the button is the confirmation (docs/DECISIONS.md 40). Written as the copy writes (<see cref="SftpWriter"/>): a part first, renamed when whole. One audit line, without a name or a path.
    /// </summary>
    private static async Task UploadAsync(HttpContext ctx, Guid id)
    {
        if (await EnterAsync(ctx, socket: false, writes: true) is not var (scope, caller)) return;
        var services = ctx.RequestServices;
        await services.GetRequiredService<SessionSettings>().CurrentAsync(ctx.RequestAborted);
        if (!services.GetRequiredService<SshRelay>().UploadEnabled) { await HttpErrors.WriteAsync(ctx, Error.Forbidden(CopyCodes.Off, "Writing to a computer is off.")); return; }
        var query = ctx.Request.Query;
        var name = query["name"].ToString();
        var conflict = query["conflict"].ToString() is { Length: > 0 } given ? given : CopyConflicts.Ask;
        if (!CopyConflicts.Valid(conflict)) { await HttpErrors.WriteAsync(ctx, Error.Invalid("invalid", "Unknown conflict rule.")); return; }
        if (!CopyNames.Valid(name)) { await HttpErrors.WriteAsync(ctx, Error.Invalid(CopyCodes.BadName, "This name cannot be written.")); return; }
        if (ctx.Request.ContentLength is not { } length) { await HttpErrors.WriteAsync(ctx, Error.Invalid(CopyCodes.LengthNeeded, "The length of the file is needed.")); return; }
        if (length > SshUploadRules.MaxBytes) { await HttpErrors.WriteAsync(ctx, new Error(ErrorKind.TooLarge, CopyCodes.UploadTooBig, "The file is too large.")); return; }
        if (ctx.Features.Get<Microsoft.AspNetCore.Http.Features.IHttpMaxRequestBodySizeFeature>() is { IsReadOnly: false } limit) limit.MaxRequestBodySize = SshUploadRules.MaxBytes;

        using var place = services.GetRequiredService<CopyJobs>().TryEnter(caller.UserId);
        if (place is null) { await HttpErrors.WriteAsync(ctx, new Error(ErrorKind.TooMany, CopyCodes.Busy, "Too many copies at once.", RetryAfter: 5)); return; }
        await scope.Sql.ReleaseAsync();
        var files = services.GetRequiredService<SftpFiles>();
        var opened = await files.OpenAsync(caller.UserId, id, ctx.RequestAborted);
        if (!opened.Ok) { await HttpErrors.WriteAsync(ctx, opened.Error!); return; }
        using var login = opened.Value;
        var folder = SftpPaths.Resolve(query["path"].ToString(), login.Source.Home);
        if (folder is null) { await HttpErrors.WriteAsync(ctx, Error.Invalid(SftpFiles.BadPath, "This path is not allowed.")); return; }

        using var cap = Transfer(ctx, caller.UserId);
        cap.CancelAfter(SftpFiles.ZipMaxTime);
        var ct = cap.Token;
        var writer = new SftpWriter(login.Source, async again => await files.OpenAsync(caller.UserId, id, again) is { Ok: true } o ? o.Value.Source : null);
        long bytes = 0;
        var result = "failed";
        var writing = false;
        try
        {
            if (await Task.Run(() => login.Source.Stat(folder), ct) is not { IsDirectory: true }) { await HttpErrors.WriteAsync(ctx, Error.NotFound(CopyCodes.NotFolder, "The target folder is not there.")); return; }
            // a name that is taken is refused before the body is read
            var existing = await writer.EntriesAsync(folder, ct);
            if (existing.TryGetValue(name, out var there) && (conflict == CopyConflicts.Ask || (conflict == CopyConflicts.Replace && there.IsDirectory)))
                throw new CopyFailed(conflict == CopyConflicts.Ask ? CopyCodes.Exists : CopyCodes.ExistsKind, name);
            writing = true;
            var written = await writer.PlaceAsync(folder, name, ctx.Request.Body, length, conflict, n => bytes += n, ct);
            result = "ok";
            await ctx.Response.WriteAsJsonAsync(new { name = written, bytes }, ct);
        }
        catch (Exception e) when (e is CopyFailed or OperationCanceledException or IOException or InvalidOperationException or ObjectDisposedException or Renci.SshNet.Common.SshException)
        {
            if (result == "ok") return;                                                          // written, only the answer was lost
            if (ctx.RequestAborted.IsCancellationRequested) { result = "cancelled"; return; }    // the browser is gone: nobody to tell
            var failed = e as CopyFailed;
            var code = failed?.Code ?? (cap.IsCancellationRequested ? CopyCodes.Timeout : CopyCodes.WriteFailed);
            if (code == CopyCodes.Exists) result = "exists";
            var fields = new Dictionary<string, string>();
            if (failed?.Name is { } about) fields["name"] = about;
            if (writer.PartLeft is { } left) fields["partLeft"] = left;
            var kind = code is CopyCodes.Exists or CopyCodes.ExistsKind ? ErrorKind.Conflict : ErrorKind.BadGateway;
            await HttpErrors.WriteAsync(ctx, new Error(kind, code, "The upload is not possible.", fields.Count > 0 ? fields : null));
        }
        finally
        {
            if (writing)
                await services.GetRequiredService<TransferAudit>().WriteAsync(caller.Name, scope.Client.Address,
                    new TransferRecord(TransferDirection.Up, login.ConnectionId, result == "ok" ? 1 : 0, bytes, result, "sftp"), CancellationToken.None);
        }
    }

    /// <summary>What a transfer runs under: it ends with the request, or when the person's access ends.</summary>
    private static CancellationTokenSource Transfer(HttpContext ctx, Guid person) =>
        CancellationTokenSource.CreateLinkedTokenSource(ctx.RequestAborted, ctx.RequestServices.GetRequiredService<PersonStops>().Of(person));

    /// <summary>Content-Disposition for a download: an ASCII name to fall back on and the name in UTF-8 (RFC 6266), without characters that could disturb the header.</summary>
    internal static string ContentDisposition(string name, string disposition = "attachment")
    {
        var clean = new string(name.Select(c => char.IsControl(c) || c is '"' or '\\' or '/' or ';' ? '_' : c).ToArray());
        var ascii = new string(clean.Select(c => c < 127 && c >= 32 ? c : '_').ToArray());
        return $"{disposition}; filename=\"{ascii}\"; filename*=UTF-8''{Uri.EscapeDataString(clean)}";
    }
}
