using Renci.SshNet;
using Renci.SshNet.Sftp;

namespace Remote.Integrations.Ssh;

/// <summary>One entry of a folder as the file panel shows it. Links are listed but never followed into a ZIP.</summary>
public sealed record SftpEntry(string Name, bool IsDirectory, bool IsLink, long Size, DateTimeOffset Modified);

/// <summary>
/// A login on the target for the file panel (SFTP): list a folder, look at one entry, read a file. The calls block (the library does), so the caller runs them on a thread of its own. An interface so the logic is tested without a network.
/// Nothing is written on the target and nothing is kept on this server.
/// </summary>
public interface ISftpSource : IDisposable
{
    /// <summary>The folder SFTP starts in (the login's home), what a relative path is relative to.</summary>
    string Home { get; }
    /// <summary>The entries of a folder; at most <paramref name="max"/> are taken (a huge folder is not turned into a list of records).</summary>
    IReadOnlyList<SftpEntry> List(string directory, int max);
    SftpEntry? Stat(string path);
    Stream OpenRead(string path);
}

/// <summary>Opens an <see cref="ISftpSource"/> with the login of a connection; only the host key that is stored for it is trusted (<see cref="SftpHostKey"/>). Throws <see cref="SshException"/>.</summary>
public interface ISftpConnector
{
    Task<ISftpSource> ConnectAsync(SshConnectOptions options, string? storedHostKey, CancellationToken ct);
}

public sealed class SshNetSftpConnector : ISftpConnector
{
    public async Task<ISftpSource> ConnectAsync(SshConnectOptions o, string? storedHostKey, CancellationToken ct)
    {
        // as the shell (SshNetSession): the name is looked up here, every address is judged by the guard of decision 24 (the own networks, with the administrator's exceptions in o.Network), and the client connects to the checked address as a number
        string address;
        try { address = (await RemoteOutbound.ResolveAsync(o.Host, o.Port, o.Network, ct).ConfigureAwait(false)).ToString(); }
        catch (Base.Web.Net.OutboundRefusedException refused)
        {
            throw refused.Code switch
            {
                "outbound.own_network" => new SshException(SshFailure.OwnNetwork, RemoteOutbound.OwnNetworkText, refused),
                "outbound.unresolved" => new SshException(SshFailure.Unreachable, "The target is not reachable.", refused),
                _ => new SshException(SshFailure.NotAllowed, RemoteOutbound.NotAllowedText, refused),
            };
        }
        catch (System.Net.Sockets.SocketException e) { throw new SshException(SshFailure.Unreachable, "The target is not reachable.", e); }
        var info = new Renci.SshNet.ConnectionInfo(address, o.Port, o.User, SshNetSession.BuildAuthMethods(o)) { Timeout = o.ConnectTimeout };
        var client = new SftpClient(info) { OperationTimeout = TimeSpan.FromSeconds(30) };
        var rejected = false;
        client.HostKeyReceived += (_, e) =>
        {
            e.CanTrust = SftpHostKey.Allows(storedHostKey, new SshHostKey(e.HostKeyName, SshNetSession.Fingerprint(e.HostKey)));
            rejected = !e.CanTrust;
        };
        try
        {
            await Task.Run(client.Connect, ct).ConfigureAwait(false);
            return new Source(client);
        }
        catch (Exception e)
        {
            client.Dispose();
            if (e is OperationCanceledException && ct.IsCancellationRequested) throw;
            if (rejected) throw new SshException(SshFailure.HostKeyRejected, "Host key not trusted.", e);
            throw e switch
            {
                Renci.SshNet.Common.SshAuthenticationException => new SshException(SshFailure.LogonFailed, "Sign-in refused.", e),
                _ when e is System.Net.Sockets.SocketException || e.InnerException is System.Net.Sockets.SocketException => new SshException(SshFailure.Unreachable, "The target is not reachable.", e),
                _ => new SshException(SshFailure.Failed, "The connection to the target failed.", e),
            };
        }
    }

    private sealed class Source(SftpClient client) : ISftpSource
    {
        public string Home => client.WorkingDirectory;

        public IReadOnlyList<SftpEntry> List(string directory, int max) =>
            [.. client.ListDirectory(directory).Where(f => f.Name is not ("." or "..")).Take(max).Select(Of)];

        public SftpEntry? Stat(string path)
        {
            try { return client.Exists(path) ? Of(client.Get(path)) : null; }
            catch (Renci.SshNet.Common.SftpPathNotFoundException) { return null; }
        }

        public Stream OpenRead(string path) => client.OpenRead(path);

        private static SftpEntry Of(ISftpFile f) => new(f.Name, f.IsDirectory, f.IsSymbolicLink, f.IsDirectory ? 0 : f.Length, new DateTimeOffset(DateTime.SpecifyKind(f.LastWriteTimeUtc, DateTimeKind.Utc)));

        public void Dispose() { try { client.Dispose(); } catch (Exception) { /* already gone */ } }
    }
}
