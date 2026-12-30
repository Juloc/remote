using Base.Core;
using Base.Service;
using Remote.Connections;
using Remote.Integrations;
using Remote.Integrations.JulOs;
using Remote.Integrations.Ssh;

namespace Remote.Sessions;

/// <summary>One SSH connection as the file lists offer it: its id, its name and the folder of the connection list it stands in. Never an address or a user name.</summary>
public sealed record FileServer(Guid Id, string Name, string Folder);

/// <summary>What the file lists begin with: the person's SSH connections, whether the administrator allows writing to a computer (so a drop target can say why not), and which of them reaches the computer that was asked for:
/// a desktop has no files of its own to list, an SSH connection to the same machine has. Null: there is none.</summary>
public sealed record FileServers(IReadOnlyList<FileServer> Servers, bool Writes, Guid? Here);

/// <param name="Connection">The connection of the session that asks; empty: only the list.</param>
public sealed record FileServersQuery(Guid Connection = default);

/// <summary>The SSH connections a file can be copied between (decision 42). Execute: the connections may live in JulOS (see <see cref="ListConnections"/>).</summary>
[ServiceEndpoint("GET", "/api/remote/file-servers")]
[NoTool("the connections of the person (TOOL-04)")]
public sealed class ListFileServers(IJulOsLink link, ConnectionBook book, SessionSettings settings, SshRelay terminals) : Service<FileServersQuery, FileServers>
{
    public override ServiceInfo Info => new(Op.Execute, RemotePermissions.Use) { ReadsOnly = true };

    protected override async ValueTask<Result<FileServers>> Run(Call<FileServersQuery> c)
    {
        var access = await link.OpenAsync(c.UserId, c.Ct);
        if (!access.Ok) return access.Error!;
        var list = await book.ListAsync(access.Value, c.Ct);
        if (!list.Ok) return list.Error!;
        await settings.CurrentAsync(c.Ct);
        return new FileServers([.. list.Value.Connections.Where(r => r.Connection.Kind == ConnectionKinds.Ssh).Select(r => new FileServer(r.Connection.Id, r.Connection.Name, r.Connection.Folder))], terminals.UploadEnabled, HereOf(list.Value.Connections, c.In.Connection));
    }

    /// <summary>The SSH connection of the person to the machine of this one: itself, else one of the same JulOS machine, else one of the same address; one that signs in by itself comes first, as a list cannot ask for a password.</summary>
    internal static Guid? HereOf(IReadOnlyList<ConnectionRow> all, Guid id)
    {
        if (all.FirstOrDefault(r => r.Connection.Id == id) is not { Connection: { } me } row) return null;
        var address = me.Address.Length > 0 ? me.Address : row.MachineHost ?? "";
        if (me.Kind == ConnectionKinds.Ssh) return me.Id;
        return all.Select(r => r.Connection)
            .Where(c => c.Kind == ConnectionKinds.Ssh && ((me.HostId is not null && c.HostId == me.HostId) || (address.Length > 0 && string.Equals(c.Address, address, StringComparison.OrdinalIgnoreCase))))
            .OrderBy(c => c.AskEachTime || !(c.HasPassword || c.HasKey) ? 1 : 0).Select(c => (Guid?)c.Id).FirstOrDefault();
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
