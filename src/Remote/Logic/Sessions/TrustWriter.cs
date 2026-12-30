using Base.Service;
using Remote.Connections;

namespace Remote.Sessions;

/// <summary>
/// Remembers what the person trusted at the first use of a connection (the host key of a terminal, the certificate of a picture connection), from inside a running session. A session outlives the request that
/// opened it, so the call runs in a scope of its own, as the person who opened it (the caller was read from the session when the ticket was made), through the services <see cref="ConfirmHostKey"/> and
/// <see cref="RememberCertificate"/> (SVC-01): the permission is checked as for any call, and the vault write is the services' (never from the browser).
/// </summary>
public sealed class TrustWriter(IServiceScopeFactory scopes, ConfirmHostKey confirmKey, RememberCertificate rememberCertificate, ForgetCertificate forgetCertificate, ILogger<TrustWriter> log)
{
    public Func<string, CancellationToken, Task> ForHostKey(Caller caller, Guid connection) => (fingerprint, ct) => SaveAsync(caller, connection, fingerprint, hostKey: true, ct);

    public Func<string, CancellationToken, Task> ForCertificate(Caller caller, Guid connection) => (fingerprint, ct) => SaveAsync(caller, connection, fingerprint, hostKey: false, ct);

    /// <summary>Takes the remembered certificate out of the connection (the person chose so, and the sign-in without it worked).</summary>
    public Func<CancellationToken, Task> ForForgetting(Caller caller, Guid connection) => async ct =>
    {
        await using var scope = scopes.CreateAsyncScope();
        var request = scope.ServiceProvider.GetRequiredService<RequestScope>();
        request.UseCaller(caller);
        var result = await request.Run(forgetCertificate, connection, ct);
        if (!result.Ok) log.LogWarning("The certificate of a connection could not be forgotten: {Code}", result.Error!.Code);
    };

    private async Task SaveAsync(Caller caller, Guid connection, string fingerprint, bool hostKey, CancellationToken ct)
    {
        await using var scope = scopes.CreateAsyncScope();
        var request = scope.ServiceProvider.GetRequiredService<RequestScope>();
        request.UseCaller(caller);
        var input = new TrustInput(connection, fingerprint);
        var result = hostKey ? await request.Run(confirmKey, input, ct) : await request.Run(rememberCertificate, input, ct);
        // a trust that could not be written is not an error of the session (it asks again the next time), but it is told in the log, with no fingerprint
        if (!result.Ok) log.LogWarning("The trust of a connection could not be remembered: {Code}", result.Error!.Code);
    }
}
