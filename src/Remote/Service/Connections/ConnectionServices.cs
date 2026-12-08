using Base.Core;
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

/// <summary>Takes a connection and its stored login out of the vault for good.</summary>
[NoTool("it deletes the logins of the person (TOOL-04)")]
public sealed class DeleteConnection(IJulOsLink link, ConnectionBook book) : Service<Guid, None>
{
    public override ServiceInfo Info => new(Op.Execute, RemotePermissions.Use) { Danger = Danger.Dangerous };

    protected override async ValueTask<Result<None>> Run(Call<Guid> c)
    {
        var access = await link.OpenAsync(c.UserId, c.Ct);
        return access.Ok ? await book.DeleteAsync(access.Value, c.In, c.Ct) : access.Error!;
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
