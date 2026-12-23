using Base.Core;
using Base.Data;
using Base.Service;
using Remote.Integrations.JulOs;

namespace Remote.Connections;

/// <summary>The permission of everything the person does with their connections and machines (SEC-03).</summary>
public static class RemotePermissions
{
    public const string Use = "remote.use";
}

/// <summary>
/// The connections of the person and their machines, merged (the vault and the list of JulOS). Execute: the data is in JulOS, so there is no database call of the framework and no transaction (the one read of the person's sub
/// and the connection is <see cref="IJulOsLink"/>'s, on its own connection: a page that asks for this declares a [Budget] and says why, PERF-02). The answer has no secret, only whether one is stored.
/// </summary>
[NoTool("the connections hold the person's logins; a tool never reads them (TOOL-04)")]
public sealed class ListConnections(IJulOsLink link, ConnectionBook book) : Service<None, ConnectionList>
{
    public override ServiceInfo Info => new(Op.Execute, RemotePermissions.Use);

    protected override async ValueTask<Result<ConnectionList>> Run(Call<None> c)
    {
        var access = await link.OpenAsync(c.UserId, c.Ct);
        return access.Ok ? await book.ListAsync(access.Value, c.Ct) : access.Error!;
    }
}

/// <summary>One machine of the person for the switcher of a session page: what its mark is made of (id, name, the chosen colour, label and sign) and its kind. No address, no login.</summary>
public sealed record MachineEntry(Guid Id, string Name, string Kind, string Colour, string Label, string Icon);

public sealed record MachineMarks(IReadOnlyList<MachineEntry> Machines);

/// <summary>
/// The connections of the person as the switcher of a session page shows them: the mark and the name, nothing to connect with (the page of the chosen one asks for that itself). Execute for the same reason as <see cref="ListConnections"/>.
/// </summary>
[NoTool("it tells which machines the person connects to (TOOL-04)")]
[ServiceEndpoint("GET", "/api/remote/machines")]
public sealed class ListMachines(IJulOsLink link, ConnectionBook book) : Service<None, MachineMarks>
{
    public override ServiceInfo Info => new(Op.Execute, RemotePermissions.Use);

    protected override async ValueTask<Result<MachineMarks>> Run(Call<None> c)
    {
        var access = await link.OpenAsync(c.UserId, c.Ct);
        if (!access.Ok) return access.Error!;
        var list = await book.ListAsync(access.Value, c.Ct);
        if (!list.Ok) return list.Error!;
        return new MachineMarks([.. list.Value.Connections.Select(r => new MachineEntry(r.Connection.Id, r.Connection.Name, r.Connection.Kind, r.Connection.Colour, r.Connection.Label, r.Connection.Icon))]);
    }
}

/// <summary>Connection ids, the latest opened first.</summary>
public sealed record RecentList(IReadOnlyList<Guid> Ids);

/// <summary>The ids of the connections the person opened, the latest first (<see cref="LastUsed"/>). Apart from <see cref="ListConnections"/>, so only the page that shows them reads them.</summary>
[NoTool("it tells what the person connects to (TOOL-04)")]
public sealed class RecentConnections(DataSources data) : Service<None, RecentList>
{
    public override ServiceInfo Info => new(Op.Execute, RemotePermissions.Use);

    protected override async ValueTask<Result<RecentList>> Run(Call<None> c) => new RecentList(await LastUsed.ListAsync(data, c.UserId, c.Ct));
}

/// <summary>One connection for its page and its form, with its version (the form posts it back). No secret: <c>HasPassword</c> and <c>HasKey</c> only say that one is stored.</summary>
[NoTool("the connections hold the person's logins; a tool never reads them (TOOL-04)")]
public sealed class ReadConnection(IJulOsLink link, ConnectionBook book) : Service<Guid, ConnectionRow>
{
    public override ServiceInfo Info => new(Op.Execute, RemotePermissions.Use);

    protected override async ValueTask<Result<ConnectionRow>> Run(Call<Guid> c)
    {
        var access = await link.OpenAsync(c.UserId, c.Ct);
        return access.Ok ? await book.ReadAsync(access.Value, c.In, c.Ct) : access.Error!;
    }
}

/// <summary>Makes or changes a connection (see <see cref="ConnectionBook.SaveAsync"/>). The input checks itself before JulOS is asked (FORM-02). It handles the secrets of the person, so it is never a tool.</summary>
[NoTool("it handles the logins of the person (TOOL-04)")]
public sealed class SaveConnection(IJulOsLink link, ConnectionBook book) : Service<ConnectionInput, SavedConnection>
{
    public override ServiceInfo Info => new(Op.Execute, RemotePermissions.Use) { Secret = true };

    protected override Error? Validate(ConnectionInput input) => input.Clean().Check.Error;

    protected override async ValueTask<Result<SavedConnection>> Run(Call<ConnectionInput> c)
    {
        var access = await link.OpenAsync(c.UserId, c.Ct);
        return access.Ok ? await book.SaveAsync(access.Value, c.In, c.Ct) : access.Error!;
    }
}

/// <summary>
/// What quick connect posts: the kind, the address, the port and the login typed to connect once. It is checked as a saved connection is (<see cref="ConnectionInput"/>): the same kinds, address pattern, port range and lengths. An empty password asks on the
/// session page ("ask each time"), as a saved connection that asks each time does.
/// </summary>
public sealed record QuickInput(string Kind, string? Address = null, int? Port = null, string? User = null, string? Password = null)
{
    public ConnectionInput ToInput()
    {
        var address = (Address ?? "").Trim();
        var name = address.Length == 0 ? "Quick" : address.Length > ConnectionRules.MaxName ? address[..ConnectionRules.MaxName] : address;
        return new ConnectionInput(null, 0, name, Kind, Address: Address, Port: Port, User: User, Password: Password, AskEachTime: string.IsNullOrEmpty(Password));
    }
}

/// <summary>The answer of a quick connect: the id the session pages open it by, and its kind. No address, no login.</summary>
public sealed record QuickReply(Guid Id, string Kind);

/// <summary>
/// Quick connect: opens a session to a target typed now, without saving anything. The target and the login are kept in the server's memory only (<see cref="QuickConnections"/>, for this person), and the answer is the id the session pages open it by: the
/// session page and the ticket read it like a saved connection. Nothing reaches the vault, the database or a log. Same permission as every session.
/// </summary>
[NoTool("it holds a login of the person (TOOL-04)")]
public sealed class QuickConnect(IJulOsLink link, ConnectionBook book) : Service<QuickInput, QuickReply>
{
    public override ServiceInfo Info => new(Op.Execute, RemotePermissions.Use) { Secret = true };

    protected override Error? Validate(QuickInput input) => input.ToInput().Clean().Check.Error;

    protected override async ValueTask<Result<QuickReply>> Run(Call<QuickInput> c)
    {
        var access = await link.OpenAsync(c.UserId, c.Ct);
        if (!access.Ok) return access.Error!;
        var (value, typed, _) = c.In.ToInput().Clean();
        var made = book.AddQuick(access.Value, new StoredConnection(value, typed));
        return made.Ok ? new QuickReply(made.Value, value.Kind) : made.Error!;
    }
}

/// <summary>Which connection moves and which way: -1 up, +1 down.</summary>
public sealed record MoveInput(Guid Id, int Direction)
{
    public Error? Check()
    {
        var v = new Validator();
        if (Id == Guid.Empty) v.Fail("id", Validator.Required);
        if (Direction is not (-1 or 1)) v.Fail("direction", Validator.NotValid);
        return v.Error;
    }
}

/// <summary>"Move up" or "Move down" of a row of the list: swaps the connection with its neighbour in its group (see <see cref="ConnectionBook.MoveAsync"/>). Only the person's own connections can be moved.</summary>
[NoTool("it changes the connections of the person (TOOL-04)")]
public sealed class MoveConnection(IJulOsLink link, ConnectionBook book) : Service<MoveInput, None>
{
    public override ServiceInfo Info => new(Op.Execute, RemotePermissions.Use);

    protected override Error? Validate(MoveInput input) => input.Check();

    protected override async ValueTask<Result<None>> Run(Call<MoveInput> c)
    {
        var access = await link.OpenAsync(c.UserId, c.Ct);
        return access.Ok ? await book.MoveAsync(access.Value, c.In.Id, c.In.Direction, c.Ct) : access.Error!;
    }
}

/// <summary>Takes a connection and its stored login out of the vault for good.</summary>
[NoTool("it deletes the logins of the person (TOOL-04)")]
public sealed class DeleteConnection(IJulOsLink link, ConnectionBook book, DataSources data) : Service<Guid, None>
{
    public override ServiceInfo Info => new(Op.Execute, RemotePermissions.Use) { Danger = Danger.Dangerous };

    protected override async ValueTask<Result<None>> Run(Call<Guid> c)
    {
        var access = await link.OpenAsync(c.UserId, c.Ct);
        if (!access.Ok) return access.Error!;
        var deleted = await book.DeleteAsync(access.Value, c.In, c.Ct);
        // its picture goes with it (it shows what was on the screen)
        if (deleted.Ok) await data.Write.ExecAsync("delete from last_pictures where user_id = $1 and connection_id = $2", c.Ct, c.UserId, c.In);
        return deleted;
    }
}

/// <summary>The fingerprint the person trusted for a connection (<see cref="ConnectionBook.RememberTrustAsync"/>).</summary>
public sealed record TrustInput(Guid Id, string Fingerprint)
{
    /// <summary>The one check of both trust services: a connection id and a short printable fingerprint.</summary>
    public Error? Check()
    {
        var v = new Validator();
        if (Id == Guid.Empty) v.Fail("id", Validator.Required);
        if (string.IsNullOrEmpty(Fingerprint)) v.Fail("fingerprint", Validator.Required);
        else if (!ConnectionRules.Fingerprint().IsMatch(Fingerprint)) v.Fail("fingerprint", Validator.NotValid);
        return v.Error;
    }
}

/// <summary>Remembers the host key of a terminal: at the first use, or after the person accepted a changed one (the session asks, never decides alone).</summary>
[NoTool("it changes what a login trusts (TOOL-04)")]
public sealed class ConfirmHostKey(IJulOsLink link, ConnectionBook book) : Service<TrustInput, None>
{
    public override ServiceInfo Info => new(Op.Execute, RemotePermissions.Use);

    protected override Error? Validate(TrustInput input) => input.Check();

    protected override async ValueTask<Result<None>> Run(Call<TrustInput> c)
    {
        var access = await link.OpenAsync(c.UserId, c.Ct);
        return access.Ok ? await book.RememberTrustAsync(access.Value, c.In.Id, TrustKind.HostKey, c.In.Fingerprint, c.Ct) : access.Error!;
    }
}

/// <summary>Remembers the certificate of an RDP or VNC target (trust on first use, or after a warning the person accepted).</summary>
[NoTool("it changes what a login trusts (TOOL-04)")]
public sealed class RememberCertificate(IJulOsLink link, ConnectionBook book) : Service<TrustInput, None>
{
    public override ServiceInfo Info => new(Op.Execute, RemotePermissions.Use);

    protected override Error? Validate(TrustInput input) => input.Check();

    protected override async ValueTask<Result<None>> Run(Call<TrustInput> c)
    {
        var access = await link.OpenAsync(c.UserId, c.Ct);
        return access.Ok ? await book.RememberTrustAsync(access.Value, c.In.Id, TrustKind.Certificate, c.In.Fingerprint, c.Ct) : access.Error!;
    }
}

/// <summary>Which item of the person's vault belongs to a connection: the connection and the item's id (null or empty: none).</summary>
public sealed record VaultItemInput(Guid Connection, string? Item = null)
{
    public Error? Check()
    {
        var v = new Validator();
        if (Connection == Guid.Empty) v.Fail("connection", Validator.Required);
        if (!string.IsNullOrEmpty(Item) && ConnectionRules.VaultItemId(Item) is null) v.Fail("item", Validator.NotValid);
        return v.Error;
    }
}

/// <summary>
/// The person chose an item of their vault for a connection ("remember for this connection"): the id is kept in the vault entry of the connection, so the next session offers that item first (decision 11). Called by the script of a session page, so it is an endpoint;
/// it holds only an id, never a secret, and the server never sees the item. The connection is read from the person's own vault in JulOS, so another person's connection is not found.
/// </summary>
[ServiceEndpoint("POST", "/api/remote/vault-item", MaxBody = 1024)]
[NoTool("it changes what a login of the person points to (TOOL-04)")]
public sealed class RememberVaultItem(IJulOsLink link, ConnectionBook book) : Service<VaultItemInput, None>
{
    public override ServiceInfo Info => new(Op.Execute, RemotePermissions.Use);

    protected override Error? Validate(VaultItemInput input) => input.Check();

    protected override async ValueTask<Result<None>> Run(Call<VaultItemInput> c)
    {
        var access = await link.OpenAsync(c.UserId, c.Ct);
        return access.Ok ? await book.RememberVaultItemAsync(access.Value, c.In.Connection, c.In.Item, c.Ct) : access.Error!;
    }
}

/// <summary>
/// What the session's menu changes about a connection (decision 19): sound, speed over looks (RDP) and the resolution (RDP, VNC). A field that is null stays as it is. The change is checked by <see cref="Check"/> (the resolution is one of
/// <see cref="ConnectionRules.Resolutions"/>) and by the kind of the stored connection when it is applied.
/// </summary>
public sealed record SessionSettingsInput(Guid Connection, bool? Sound = null, bool? Performance = null, string? Resolution = null)
{
    public Error? Check()
    {
        var v = new Validator();
        if (Connection == Guid.Empty) v.Fail("connection", Validator.Required);
        if (Resolution is not null && !ConnectionRules.Resolutions.Contains(Resolution)) v.Fail("resolution", Validator.NotValid);
        return v.Error;
    }
}

/// <summary>
/// The person changed sound, speed or resolution in the session's menu: kept in the vault entry of the connection, so every device sees it. Only these fields change; the entry is read again and written with the version just read (like the trust and the
/// vault item), so the secrets and a change made elsewhere meanwhile stay. Called by the script of a session page, so it is an endpoint.
/// </summary>
[ServiceEndpoint("POST", "/api/remote/session-settings", MaxBody = 1024)]
[NoTool("it changes a connection of the person (TOOL-04)")]
public sealed class SaveSessionSettings(IJulOsLink link, ConnectionBook book) : Service<SessionSettingsInput, None>
{
    public override ServiceInfo Info => new(Op.Execute, RemotePermissions.Use);

    protected override Error? Validate(SessionSettingsInput input) => input.Check();

    protected override async ValueTask<Result<None>> Run(Call<SessionSettingsInput> c)
    {
        var access = await link.OpenAsync(c.UserId, c.Ct);
        return access.Ok ? await book.ChangeSessionSettingsAsync(access.Value, c.In, c.Ct) : access.Error!;
    }
}
