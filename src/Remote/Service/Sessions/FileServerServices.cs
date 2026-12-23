using Base.Core;
using Base.Service;
using Remote.Connections;
using Remote.Integrations;
using Remote.Integrations.JulOs;
using Remote.Integrations.Ssh;

namespace Remote.Sessions;

/// <summary>One SSH connection as the file lists offer it: its id, its name and the folder of the connection list it stands in. Never an address or a user name.</summary>
public sealed record FileServer(Guid Id, string Name, string Folder);

/// <summary>What the file lists begin with: the person's SSH connections and whether the administrator allows writing to a computer (so a drop target can say why not).</summary>
public sealed record FileServers(IReadOnlyList<FileServer> Servers, bool Writes);

/// <summary>The SSH connections a file can be copied between (decision 42). Execute: the connections may live in JulOS (see <see cref="ListConnections"/>).</summary>
[ServiceEndpoint("GET", "/api/remote/file-servers")]
[NoTool("the connections of the person (TOOL-04)")]
public sealed class ListFileServers(IJulOsLink link, ConnectionBook book, SessionSettings settings, SshRelay terminals) : Service<None, FileServers>
{
    public override ServiceInfo Info => new(Op.Execute, RemotePermissions.Use);

    protected override async ValueTask<Result<FileServers>> Run(Call<None> c)
    {
        var access = await link.OpenAsync(c.UserId, c.Ct);
        if (!access.Ok) return access.Error!;
        var list = await book.ListAsync(access.Value, c.Ct);
        if (!list.Ok) return list.Error!;
        await settings.CurrentAsync(c.Ct);
        return new FileServers([.. list.Value.Connections.Where(r => r.Connection.Kind == ConnectionKinds.Ssh).Select(r => new FileServer(r.Connection.Id, r.Connection.Name, r.Connection.Folder))], terminals.UploadEnabled);
    }
}

/// <summary>Make the folder <paramref name="Name"/> inside the folder <paramref name="Path"/> of a connection. <paramref name="Conflict"/>: as a copy; replace uses a folder that is already there.</summary>
public sealed record MakeFolderInput(Guid Connection, string Path, string Name, string? Conflict = null)
{
    public string Mode => string.IsNullOrEmpty(Conflict) ? CopyConflicts.Ask : Conflict;

    public Error? Check()
    {
        var v = new Validator();
        if (!CopyNames.Valid(Name)) v.Fail("name", Validator.NotValid);
        if (!CopyConflicts.Valid(Mode)) v.Fail("conflict", Validator.NotValid);
        return v.Error;
    }
}

public sealed record FolderMade(string Name, string Path);

/// <summary>
/// The folders of a dropped folder, one by one, before its files are uploaded into them (decision 42). The switch and the guard of a copy: writing allowed, the person's own connection, stored login and host key. A link is never taken for a folder.
/// </summary>
[ServiceEndpoint("POST", "/api/remote/folder", MaxBody = 8192)]
[NoTool("writing to a computer for the AI is not part of this (TOOL-04)")]
public sealed class MakeFolder(SftpFiles files, CopyJobs jobs, SessionSettings settings, SshRelay terminals, TransferAudit audit) : Service<MakeFolderInput, FolderMade>
{
    public override ServiceInfo Info => new(Op.Execute, RemotePermissions.Use);

    protected override Error? Validate(MakeFolderInput input) => input.Check();

    protected override async ValueTask<Result<FolderMade>> Run(Call<MakeFolderInput> c)
    {
        await settings.CurrentAsync(c.Ct);
        if (!terminals.UploadEnabled) return Error.Forbidden(CopyCodes.Off, "Writing to a computer is off.");
        using var place = jobs.TryEnter(c.UserId);
        if (place is null) return new Error(ErrorKind.TooMany, CopyCodes.Busy, "Too many copies at once.", RetryAfter: 5);
        var opened = await files.OpenAsync(c.UserId, c.In.Connection, c.Ct);
        if (!opened.Ok) return opened.Error!;
        using var login = opened.Value;
        var folder = SftpPaths.Resolve(c.In.Path, login.Source.Home);
        if (folder is null) return Error.Invalid(SftpFiles.BadPath, "This path is not allowed.");
        var writer = new SftpWriter(login.Source, _ => Task.FromResult<ISftpSource?>(null));
        try
        {
            if (await Task.Run(() => login.Source.Stat(folder), c.Ct) is not { IsDirectory: true }) return Error.NotFound(CopyCodes.NotFolder, "The target folder is not there.");
            var existing = await writer.EntriesAsync(folder, c.Ct);
            if (c.In.Mode == CopyConflicts.Replace && existing.TryGetValue(c.In.Name, out var old))
                return old is { IsDirectory: true, IsLink: false } ? new FolderMade(c.In.Name, CopyNames.Join(folder, c.In.Name)) : Refused(CopyCodes.ExistsKind, c.In.Name);
            var name = SftpWriter.FreeName(c.In.Name, c.In.Mode, existing, folder: true);
            await writer.MakeDirectoryAsync(CopyNames.Join(folder, name), c.Ct);
            await audit.WriteAsync(c.Caller.Name, c.Client.Address, new TransferRecord(TransferDirection.Up, login.ConnectionId, 0, 0, "ok", "sftp"), c.Ct);
            return new FolderMade(name, CopyNames.Join(folder, name));
        }
        catch (CopyFailed f) { return Refused(f.Code, f.Name ?? c.In.Name); }
        catch (Exception e) when (e is not OperationCanceledException) { return new Error(ErrorKind.BadGateway, SftpFiles.Unreachable, "The computer cannot be reached."); }
    }

    private static Error Refused(string code, string name) =>
        new(code is CopyCodes.Exists or CopyCodes.ExistsKind ? ErrorKind.Conflict : ErrorKind.BadGateway, code, "The folder cannot be made.", new Dictionary<string, string> { ["name"] = name });
}
