using Base.Core;
using Base.Service;
using Remote.Connections;
using Remote.Integrations.Ssh;

namespace Remote.Sessions;

/// <summary>
/// Starts a copy from one computer to another (both over SFTP, through this server, nothing stored here). The button is the confirmation (docs/DECISIONS.md 40); the administrator's switch of the terminal upload is checked here at every
/// start. Both connections are the person's as the file panel opens them: stored login, stored host key, the outbound guard. What can be refused is refused now; the copy itself runs as a job (<see cref="CopyJobs"/>).
/// An Execute service: it talks to two computers.
/// </summary>
[ServiceEndpoint("POST", "/api/remote/copy", MaxBody = 8192)]
[NoTool("writing to a computer for the AI is not part of this (TOOL-04)")]
public sealed class StartFileCopy(SftpFiles files, CopyJobs jobs, SessionSettings settings, SshRelay terminals) : Service<StartCopyInput, CopyStarted>
{
    public override ServiceInfo Info => new(Op.Execute, RemotePermissions.Use);

    protected override Error? Validate(StartCopyInput input) => input.Check();

    protected override async ValueTask<Result<CopyStarted>> Run(Call<StartCopyInput> c)
    {
        var limits = await settings.CurrentAsync(c.Ct);
        if (!terminals.UploadEnabled) return Error.Forbidden(CopyCodes.Off, "Writing to a computer is off.");
        var place = jobs.TryEnter(c.UserId);
        if (place is null) return new Error(ErrorKind.TooMany, CopyCodes.Busy, "Too many copies at once.", RetryAfter: 5);
        SftpLogin? from = null, to = null;
        var handed = false;
        try
        {
            var source = await files.OpenAsync(c.UserId, c.In.From, c.Ct);
            if (!source.Ok) return Side(source.Error!, "from");
            from = source.Value;
            var target = await files.OpenAsync(c.UserId, c.In.To, c.Ct);
            if (!target.Ok) return Side(target.Error!, "to");
            to = target.Value;

            var sourcePath = SftpPaths.Resolve(c.In.Path, from.Source.Home);
            var folder = SftpPaths.Resolve(c.In.Folder, to.Source.Home);
            if (sourcePath is null || folder is null || SftpPaths.NameOf(sourcePath) is not { } name) return Error.Invalid(SftpFiles.BadPath, "This path is not allowed.");
            if (!CopyNames.Valid(name)) return Error.Invalid(CopyCodes.BadName, "This name cannot be written.");

            // the source as its folder lists it: a link shows as a link there, a look at the path itself would follow it
            var parent = sourcePath[..Math.Max(1, sourcePath.LastIndexOf('/'))];
            var entry = await Look(() => from.Source.List(parent, int.MaxValue).FirstOrDefault(e => e.Name == name), c.Ct);
            if (entry is null) return Error.NotFound(SftpFiles.NotFound, "Not found.");
            if (entry.IsLink) return Error.Invalid(SftpFiles.BadPath, "A link is not copied.");
            if (await Look(() => to.Source.Stat(folder), c.Ct) is not { IsDirectory: true }) return Error.NotFound(CopyCodes.NotFolder, "The target folder is not there.");
            if (c.In.From == c.In.To && entry.IsDirectory && (folder == sourcePath || folder.StartsWith(sourcePath + "/", StringComparison.Ordinal)))
                return Error.Invalid(CopyCodes.IntoItself, "A folder cannot be copied into itself.");

            var there = await Look(() => to.Source.List(folder, int.MaxValue).FirstOrDefault(e => e.Name == name), c.Ct);
            if (there is not null && c.In.Mode == CopyConflicts.Ask) return Exists(CopyCodes.Exists, name);
            if (there is not null && c.In.Mode == CopyConflicts.Replace && (there.IsDirectory != entry.IsDirectory || (entry.IsDirectory && there.IsLink))) return Exists(CopyCodes.ExistsKind, name);

            var (userId, toId) = (c.UserId, c.In.To);
            var order = new CopyOrder(userId, c.Caller.Name, c.Client.Address, from, to, sourcePath, entry, folder, c.In.Mode, limits.CopyMaxBytes,
                async ct => await files.OpenAsync(userId, toId, ct) is { Ok: true } again ? again.Value.Source : null);
            var job = jobs.Start(order, place);
            handed = true;
            return new CopyStarted(job.Id);
        }
        catch (Exception e) when (e is not OperationCanceledException)
        {
            return new Error(ErrorKind.BadGateway, SftpFiles.Unreachable, "The computer cannot be reached.");
        }
        finally
        {
            if (!handed)
            {
                from?.Dispose();
                to?.Dispose();
                place.Dispose();
            }
        }
    }

    private static Task<T?> Look<T>(Func<T?> call, CancellationToken ct) => Task.Run(call, ct);

    private static Error Exists(string code, string name) => new(ErrorKind.Conflict, code, "Something with this name is already there.", new Dictionary<string, string> { ["name"] = name });

    /// <summary>Which of the two computers a refusal is about.</summary>
    private static Error Side(Error error, string side) => error with { Fields = new Dictionary<string, string> { ["side"] = side } };
}

/// <summary>Where the person's copy stands.</summary>
[ServiceEndpoint("GET", "/api/remote/copy/{id}")]
[NoTool("it names files of the person (TOOL-04)")]
public sealed class ReadFileCopy(CopyJobs jobs) : Service<CopyRef, CopyState>
{
    public override ServiceInfo Info => new(Op.Execute, RemotePermissions.Use) { ReadsOnly = true };

    protected override ValueTask<Result<CopyState>> Run(Call<CopyRef> c) =>
        ValueTask.FromResult<Result<CopyState>>(jobs.Find(c.UserId, c.In.Id) is { } job ? job.State : Error.NotFound(CopyCodes.Gone, "This copy is not there any more."));
}

/// <summary>The report of a folder download the page started, by the number it chose.</summary>
public sealed record ZipRef(string Id);

/// <summary>How the person's folder download stands, and what it left out.</summary>
[ServiceEndpoint("GET", "/api/remote/zip/{id}")]
[NoTool("it tells about a transfer of the person (TOOL-04)")]
public sealed class ReadZipReport(ZipReports reports) : Service<ZipRef, ZipReport>
{
    public override ServiceInfo Info => new(Op.Execute, RemotePermissions.Use) { ReadsOnly = true };

    protected override ValueTask<Result<ZipReport>> Run(Call<ZipRef> c) =>
        ValueTask.FromResult<Result<ZipReport>>(reports.Find(c.UserId, c.In.Id) is { } report ? report : Error.NotFound("files.zip_unknown", "There is no report of this download."));
}

/// <summary>Stops the person's copy; the part being written is removed.</summary>
[ServiceEndpoint("POST", "/api/remote/copy/{id}/cancel", MaxBody = 256)]
[NoTool("it acts on a transfer of the person (TOOL-04)")]
public sealed class CancelFileCopy(CopyJobs jobs) : Service<CopyRef, None>
{
    public override ServiceInfo Info => new(Op.Execute, RemotePermissions.Use);

    protected override ValueTask<Result<None>> Run(Call<CopyRef> c)
    {
        if (jobs.Find(c.UserId, c.In.Id) is not { } job) return ValueTask.FromResult<Result<None>>(Error.NotFound(CopyCodes.Gone, "This copy is not there any more."));
        job.Stop();
        return ValueTask.FromResult<Result<None>>(new None());
    }
}
