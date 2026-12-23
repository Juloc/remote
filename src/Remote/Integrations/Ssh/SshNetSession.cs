using System.Net;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Threading.Channels;
using Renci.SshNet;
using Renci.SshNet.Common;
using ConnectionInfo = Renci.SshNet.ConnectionInfo;   // the web SDK also brings an ASP.NET one

namespace Remote.Integrations.Ssh;

/// <summary>
/// <see cref="ISshSession"/> mit SSH.NET (MIT). Passwort und "keyboard-interactive" (viele Server mit PAM fragen so), Host-Schluessel ueber
/// den Rueckruf. Die Shell wird in einem eigenen Thread gelesen (ShellStream blockiert) und ueber einen begrenzten Kanal weitergereicht:
/// ist der Browser langsam, fuellt sich der Kanal, der Thread wartet, und das SSH-Fenster bremst das Ziel.
/// </summary>
public sealed class SshNetSession : ISshSession
{
    private const int ChunkSize = 16 * 1024;

    private SshClient? _client;
    private ShellStream? _shell;
    private Channel<byte[]>? _output;
    private byte[]? _pending;
    private int _pendingOffset;
    private int _cols, _rows;
    private bool _hostKeyRejected;
    private readonly CancellationTokenSource _stop = new();                 // beendet den Lese-Thread, auch wenn niemand mehr aus dem Kanal liest

    public SshHostKey? PresentedHostKey { get; private set; }

    public async Task ConnectAsync(SshConnectOptions o, Func<SshHostKey, bool> trustHostKey, CancellationToken ct)
    {
        // SSH.NET cannot take a socket: the name is looked up here, every address is judged by the base's guard (SEC-09, decision 24), and SSH.NET connects to the checked address as a number, so it never looks the name up
        // itself (nothing can change between the check and the connection). A refusal ends here, before any byte is sent. The host key and the SFTP connection of an upload use this same checked address.
        IPAddress[] addresses;
        try { addresses = await RemoteOutbound.ResolveAllAsync(o.Host, o.Port, o.Network, ct).ConfigureAwait(false); }
        catch (Base.Web.Net.OutboundRefusedException refused)
        {
            throw refused.Code switch
            {
                "outbound.own_network" => new SshException(SshFailure.OwnNetwork, RemoteOutbound.OwnNetworkText, refused),
                "outbound.unresolved" => new SshException(SshFailure.Unreachable, "Das Ziel ist nicht erreichbar.", refused),
                _ => new SshException(SshFailure.NotAllowed, RemoteOutbound.NotAllowedText, refused),
            };
        }
        catch (SocketException e) { throw new SshException(SshFailure.Unreachable, "Das Ziel ist nicht erreichbar.", e); }
        // Every address passed the guard; they are tried in the order of the resolver and the first that answers is used (a dual-stack name may list an address the target does not listen on).
        // Only a failed connect (no socket answer) moves on to the next; a refused host key, a failed sign-in or a timeout ends the attempt.
        for (var i = 0; i < addresses.Length; i++)
        {
            var info = new ConnectionInfo(addresses[i].ToString(), o.Port, o.User, BuildAuthMethods(o)) { Timeout = o.ConnectTimeout, MaxSessions = 2 };   // Shell und ein kurzer Exec-Kanal fuer die Pruefung vor einem Programmstart
            var client = new SshClient(info) { KeepAliveInterval = TimeSpan.FromSeconds(30) };
            client.HostKeyReceived += (_, e) =>
            {
                var key = new SshHostKey(e.HostKeyName, Fingerprint(e.HostKey));
                PresentedHostKey = key;
                e.CanTrust = trustHostKey(key);
                _hostKeyRejected = !e.CanTrust;
            };
            _client = client;
            try
            {
                await client.ConnectAsync(ct).ConfigureAwait(false);
                _cols = o.Cols; _rows = o.Rows;
                // Terminalart wie ein gewoehnliches Terminal; die Groesse in Zeichen, Pixel unbekannt (0)
                _shell = client.CreateShellStream("xterm-256color", (uint)o.Cols, (uint)o.Rows, 0, 0, ChunkSize);
                break;
            }
            catch (Exception e)
            {
                var more = i < addresses.Length - 1 && !ct.IsCancellationRequested && !_hostKeyRejected && (e is SocketException || e.InnerException is SocketException);
                try { client.Dispose(); } catch (Exception) { /* schon weg */ }
                if (!more) throw Translate(e, ct);
            }
        }

        _output = Channel.CreateBounded<byte[]>(new BoundedChannelOptions(32) { SingleReader = true, SingleWriter = true, FullMode = BoundedChannelFullMode.Wait });
        var shell = _shell!;
        var output = _output;
        _ = Task.Factory.StartNew(() => PumpShell(shell, output, _stop.Token), CancellationToken.None, TaskCreationOptions.LongRunning, TaskScheduler.Default);
    }

    /// <summary>
    /// Die Anmeldearten in der Reihenfolge: Schluessel (mit Passphrase), dann Passwort und "keyboard-interactive" wenn ein Passwort da ist.
    /// Ein Schluessel, der sich nicht lesen laesst, ist eine abgelehnte Anmeldung; die Meldung nennt weder Schluessel noch Passphrase.
    /// </summary>
    internal static AuthenticationMethod[] BuildAuthMethods(SshConnectOptions o)
    {
        var methods = new List<AuthenticationMethod>();
        if (o.PrivateKey.Length > 0)
        {
            try
            {
                using var stream = new MemoryStream(System.Text.Encoding.UTF8.GetBytes(o.PrivateKey));
                var key = o.Passphrase.Length > 0 ? new PrivateKeyFile(stream, o.Passphrase) : new PrivateKeyFile(stream);
                methods.Add(new PrivateKeyAuthenticationMethod(o.User, key));
            }
            catch (Exception e) when (e is not OperationCanceledException)   // the library throws many kinds for a bad key or passphrase
            {
                throw new SshException(SshFailure.LogonFailed, "Der private Schlüssel lässt sich nicht lesen (Format oder Passphrase falsch).");
            }
        }
        var password = o.Password;
        if (password.Length > 0 || methods.Count == 0)
        {
            methods.Add(new PasswordAuthenticationMethod(o.User, password));
            var interactive = new KeyboardInteractiveAuthenticationMethod(o.User);
            // Jede Abfrage des Ziels wird mit dem Passwort beantwortet (nur Abfragen, die nach einem Passwort aussehen: sonst bliebe die Antwort leer)
            interactive.AuthenticationPrompt += (_, e) =>
            {
                foreach (var p in e.Prompts) p.Response = p.Request.Contains("assword", StringComparison.OrdinalIgnoreCase) ? password : "";
            };
            methods.Add(interactive);
        }
        return methods.ToArray();
    }

    /// <summary>SHA-256 des Schluessel-Blobs, Base64 ohne Auffuellung, wie bei "ssh-keygen -l".</summary>
    internal static string Fingerprint(byte[] hostKey) => "SHA256:" + Convert.ToBase64String(SHA256.HashData(hostKey)).TrimEnd('=');

    private static void PumpShell(ShellStream shell, Channel<byte[]> output, CancellationToken stop)
    {
        var buffer = new byte[ChunkSize];
        try
        {
            while (true)
            {
                var n = shell.Read(buffer, 0, buffer.Length);
                if (n <= 0) break;
                // ShellStream.Read liefert 0 erst, wenn der Kanal zu ist; Warten ist hier gewollt (Gegendruck)
                output.Writer.WriteAsync(buffer.AsSpan(0, n).ToArray(), stop).AsTask().GetAwaiter().GetResult();
            }
        }
        catch (Exception)
        {
            // Verbindung weg oder Sitzung freigegeben: das Ende ist das Ergebnis
        }
        finally
        {
            output.Writer.TryComplete();
        }
    }

    public async ValueTask<int> ReadAsync(Memory<byte> buffer, CancellationToken ct)
    {
        var output = _output ?? throw new InvalidOperationException("Nicht verbunden.");
        if (_pending is null)
        {
            if (!await output.Reader.WaitToReadAsync(ct).ConfigureAwait(false)) return 0;
            if (!output.Reader.TryRead(out _pending)) return 0;
            _pendingOffset = 0;
        }

        var n = Math.Min(buffer.Length, _pending.Length - _pendingOffset);
        _pending.AsMemory(_pendingOffset, n).CopyTo(buffer);
        _pendingOffset += n;
        if (_pendingOffset >= _pending.Length) _pending = null;
        return n;
    }

    public async ValueTask WriteAsync(ReadOnlyMemory<byte> data, CancellationToken ct)
    {
        var shell = _shell ?? throw new InvalidOperationException("Nicht verbunden.");
        await shell.WriteAsync(data, ct).ConfigureAwait(false);
        await shell.FlushAsync(ct).ConfigureAwait(false);
    }

    public void Resize(int cols, int rows)
    {
        if (_shell is null || (cols == _cols && rows == _rows)) return;
        _cols = cols; _rows = rows;
        _shell.ChangeWindowSize((uint)cols, (uint)rows, 0, 0);
    }

    public async Task<string?> ExecAsync(string command, TimeSpan timeout, CancellationToken ct)
    {
        var client = _client;
        if (client is null || !client.IsConnected) return null;
        try
        {
            // SSH.NET fuehrt den Befehl blockierend aus: in einem eigenen Thread, mit der Frist des Aufrufers (auch als Obergrenze fuer das Warten)
            return await Task.Run(() =>
            {
                using var cmd = client.CreateCommand(command);
                cmd.CommandTimeout = timeout;
                var output = cmd.Execute();
                return output;
            }, ct).WaitAsync(timeout + TimeSpan.FromMilliseconds(500), ct).ConfigureAwait(false);
        }
        catch (Exception e) when (e is not OperationCanceledException || !ct.IsCancellationRequested)
        {
            return null;                                              // Zeitueberschreitung oder Fehler: der Aufrufer fragt nicht weiter nach, er faellt auf die Shell zurueck
        }
    }

    public async Task<string> UploadAsync(SshUploadRequest r, Stream data, CancellationToken ct)
    {
        var client = _client;
        var seen = PresentedHostKey;
        if (client is null || !client.IsConnected || seen is null) throw new SshUploadException(SshUploadRules.Failed);
        if (!SshUploadRules.ValidName(r.Name)) throw new SshUploadException(SshUploadRules.BadName);
        if (!SshUploadRules.ValidDir(r.Dir)) throw new SshUploadException(SshUploadRules.BadDir);
        if (r.Size > SshUploadRules.MaxBytes) throw new SshUploadException(SshUploadRules.TooLarge);
        string? temp = null;
        try
        {
            // SSH.NET is blocking: its own thread. A second connection on the login of this one; it trusts exactly the host key this session was shown.
            return await Task.Run(() =>
            {
                using var sftp = new SftpClient(client.ConnectionInfo);
                sftp.HostKeyReceived += (_, e) => e.CanTrust = Fingerprint(e.HostKey) == seen.Fingerprint;
                // The end of the upload (cancel, session end) cuts a blocking connect, read or write by closing the connection
                using var cut = ct.Register(() => { try { sftp.Dispose(); } catch (Exception) { /* already gone */ } });
                sftp.Connect();
                ct.ThrowIfCancellationRequested();
                var dir = string.IsNullOrEmpty(r.Dir) ? sftp.WorkingDirectory : r.Dir;
                if (!sftp.Exists(dir) || !sftp.GetAttributes(dir).IsDirectory) throw new SshUploadException(SshUploadRules.BadDir);
                var final = dir.TrimEnd('/') + "/" + r.Name;
                var exists = sftp.Exists(final);
                if (exists && (!r.Overwrite || sftp.GetAttributes(final).IsDirectory)) throw new SshUploadException(SshUploadRules.Exists);
                var tempPath = dir.TrimEnd('/') + "/." + r.Name + "." + Guid.NewGuid().ToString("N")[..8] + ".part";
                temp = tempPath;
                try
                {
                    sftp.UploadFile(data, tempPath, canOverride: false);
                    ct.ThrowIfCancellationRequested();
                    if (!exists) sftp.RenameFile(tempPath, final);
                    else SftpSwap.Run((a, b) => TryReplace(sftp, a, b), sftp.RenameFile, sftp.DeleteFile, tempPath, final,
                        dir.TrimEnd('/') + "/." + Guid.NewGuid().ToString("N") + ".old", _ => { });      // the old file then stays beside it under that name
                }
                // A cut client cannot delete (and may block doing so): when the upload was ended, RemovePartAsync does it on a new connection
                catch { try { if (!ct.IsCancellationRequested && sftp.Exists(tempPath)) sftp.DeleteFile(tempPath); } catch (Exception) { /* nothing more to do */ } throw; }
                return final;
            }, ct).ConfigureAwait(false);
        }
        catch (Exception e) when (ct.IsCancellationRequested && e is not OperationCanceledException)
        {
            await RemovePartAsync(client, seen, temp).ConfigureAwait(false);
            throw new OperationCanceledException(ct);                    // the connection was cut because the upload ended
        }
        catch (OperationCanceledException)
        {
            await RemovePartAsync(client, seen, temp).ConfigureAwait(false);
            throw;
        }
        catch (Exception e) when (e is not (OperationCanceledException or SshUploadException))
        {
            await RemovePartAsync(client, seen, temp).ConfigureAwait(false);
            throw new SshUploadException(SshUploadRules.Failed);        // no text of the library: it may name paths
        }
    }

    private static bool TryReplace(SftpClient sftp, string from, string to)
    {
        try { sftp.RenameFile(from, to, isPosix: true); return true; }       // posix-rename@openssh.com
        catch (NotSupportedException) { return false; }
    }

    /// <summary>
    /// The upload client was cut (disposed) to end a blocking write, so it cannot delete the part file any more:
    /// a new short-lived connection, trusting only the same host key, does it. Bounded, errors swallowed, no library text.
    /// </summary>
    private static async Task RemovePartAsync(SshClient client, SshHostKey seen, string? temp)
    {
        if (temp is null) return;
        try
        {
            await Task.Run(() =>
            {
                using var sftp = new SftpClient(client.ConnectionInfo) { OperationTimeout = TimeSpan.FromSeconds(5) };
                sftp.HostKeyReceived += (_, e) => e.CanTrust = Fingerprint(e.HostKey) == seen.Fingerprint;
                sftp.Connect();
                if (sftp.Exists(temp)) sftp.DeleteFile(temp);
            }).WaitAsync(TimeSpan.FromSeconds(5)).ConfigureAwait(false);
        }
        catch (Exception) { /* nothing more to do */ }
    }

    private SshException Translate(Exception e, CancellationToken ct)
    {
        if (e is SshException ours) return ours;
        // Abbruch durch den Aufrufer (Browser weg) ist kein Verbindungsfehler: weiterreichen
        if (e is OperationCanceledException && ct.IsCancellationRequested) throw e;
        if (_hostKeyRejected) return new SshException(SshFailure.HostKeyRejected, "Host-Schlüssel nicht vertraut.", e);
        return e switch
        {
            SshAuthenticationException => new SshException(SshFailure.LogonFailed, "Anmeldung abgelehnt.", e),
            SshOperationTimeoutException or TimeoutException => new SshException(SshFailure.Timeout, "Zeitüberschreitung beim Verbinden.", e),
            SocketException => new SshException(SshFailure.Unreachable, "Das Ziel ist nicht erreichbar.", e),
            _ when e.InnerException is SocketException => new SshException(SshFailure.Unreachable, "Das Ziel ist nicht erreichbar.", e),
            _ => new SshException(SshFailure.Failed, "Die Verbindung zum Ziel ist fehlgeschlagen.", e),
        };
    }

    public ValueTask DisposeAsync()
    {
        // Erst den Lese-Thread aus dem Warten auf den Kanal holen, dann die Shell und den Client schliessen
        try { _stop.Cancel(); } catch (ObjectDisposedException) { /* schon weg */ }
        try { _shell?.Dispose(); } catch (Exception) { /* schon weg */ }
        try { _client?.Dispose(); } catch (Exception) { /* schon weg */ }
        return ValueTask.CompletedTask;
    }
}
