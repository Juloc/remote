namespace Remote.Integrations.Ssh;

/// <summary>Der Host-Schluessel des Ziels: Algorithmus und SHA-256-Fingerabdruck im Format von ssh-keygen ("SHA256:...").</summary>
public sealed record SshHostKey(string Algorithm, string Fingerprint)
{
    /// <summary>So steht der Schluessel in der Datenbank und in Vergleichen.</summary>
    public string Id => $"{Algorithm} {Fingerprint}";
}

public sealed record SshConnectOptions(string Host, int Port, string User, string Password, int Cols, int Rows)
{
    public TimeSpan ConnectTimeout { get; init; } = TimeSpan.FromSeconds(15);

    /// <summary>Was das Ziel erreichen darf (SEC-09, Entscheidung 24): ohne Angabe das LAN, aber nie der Server selbst oder seine eigenen Netze. Der Planer setzt die Regeln der Einstellungen; ein Test, der den eigenen Rechner anspricht, setzt sie ausdruecklich.</summary>
    public Base.Web.Net.OutboundRules Network { get; init; } = Remote.Integrations.RemoteOutbound.Strict;

    /// <summary>Privater Schluessel (PEM-Text) und seine Passphrase; leer = keiner. Nie in Logs oder Antworten (SEC-06).</summary>
    public string PrivateKey { get; init; } = "";
    public string Passphrase { get; init; } = "";

    // the generated ToString of a record would print the password and the key
    private bool PrintMembers(System.Text.StringBuilder b) { b.Append("Host = ").Append(Host).Append(", Port = ").Append(Port).Append(", User = ").Append(User); return true; }
}

public enum SshFailure { Timeout, Unreachable, LogonFailed, HostKeyRejected, Failed, OwnNetwork, NotAllowed }

/// <summary>Verbindungsfehler mit einer Art, die der Relay in einen freundlichen Text und einen Code uebersetzt. Die Meldung enthaelt nie das Passwort.</summary>
public sealed class SshException(SshFailure failure, string message, Exception? inner = null) : Exception(message, inner)
{
    public SshFailure Failure { get; } = failure;
}

/// <summary>
/// Eine SSH-Sitzung mit Shell und Pseudo-Terminal. Eine eigene Schnittstelle, damit die Bibliothek dahinter austauschbar bleibt
/// (siehe docs/ARCHITECTURE.md) und der Relay ohne Netz getestet werden kann.
/// </summary>
public interface ISshSession : IAsyncDisposable
{
    /// <summary>
    /// Verbindet, prueft den Host-Schluessel (<paramref name="trustHostKey"/> wird mit dem gezeigten Schluessel gefragt, false bricht ab),
    /// meldet sich mit dem Passwort an und oeffnet die Shell mit der Groesse in <paramref name="options"/>.
    /// </summary>
    Task ConnectAsync(SshConnectOptions options, Func<SshHostKey, bool> trustHostKey, CancellationToken ct);

    /// <summary>Der Schluessel, den das Ziel gezeigt hat (nach dem Verbindungsaufbau, auch wenn er abgelehnt wurde).</summary>
    SshHostKey? PresentedHostKey { get; }

    /// <summary>Liest Ausgabe der Shell. 0 = die Shell ist beendet oder die Verbindung weg.</summary>
    ValueTask<int> ReadAsync(Memory<byte> buffer, CancellationToken ct);

    ValueTask WriteAsync(ReadOnlyMemory<byte> data, CancellationToken ct);

    /// <summary>Fenstergroesse geaendert (SSH "window-change").</summary>
    void Resize(int cols, int rows);

    /// <summary>
    /// Fuehrt einen Befehl in einem eigenen kurzen Kanal ohne Pseudo-Terminal aus (neben der Shell) und liefert seine Standardausgabe;
    /// null bei Fehler oder wenn die Frist <paramref name="timeout"/> ablaeuft. Dient der Pruefung vor dem Start eines Programms (siehe <see cref="SshLaunchRules"/>).
    /// </summary>
    Task<string?> ExecAsync(string command, TimeSpan timeout, CancellationToken ct) => Task.FromResult<string?>(null);

    /// <summary>
    /// Legt eine Datei ueber SFTP auf dem Ziel ab (mit der Anmeldung dieser Sitzung): erst unter einem Zwischennamen, dann umbenannt. Gibt den absoluten Pfad zurueck;
    /// Fehler sind <see cref="SshUploadException"/> mit einem der Codes von <see cref="SshUploadRules"/>.
    /// </summary>
    Task<string> UploadAsync(SshUploadRequest request, Stream data, CancellationToken ct) => throw new SshUploadException(SshUploadRules.Failed);
}

public sealed record SshUploadRequest(string Dir, string Name, bool Overwrite, long Size);

public sealed class SshUploadException(string code) : Exception(code)
{
    public string Code { get; } = code;
}

/// <summary>What a file for the host must look like (the server checks it again whatever the page checked): the same rules as the upload of the files app of JulOS, moved.</summary>
public static class SshUploadRules
{
    public const string Off = "off", StepUp = "stepup", Busy = "busy", BadDir = "bad_dir", BadName = "bad_name", Exists = "exists", TooLarge = "too_large", Failed = "failed";
    public const long MaxBytes = 2L * 1024 * 1024 * 1024;       // as in the files app of JulOS
    public const int MaxNameLength = 255, MaxDirLength = 1024;

    /// <summary>An empty folder is the home of the user; otherwise an absolute path without "..", control characters or a backslash.</summary>
    public static bool ValidDir(string? dir)
    {
        if (string.IsNullOrEmpty(dir)) return true;
        if (dir.Length > MaxDirLength || dir[0] != '/' || dir.Any(c => char.IsControl(c) || c == '\\')) return false;
        return !dir.Split('/').Contains("..");
    }

    public static bool ValidName(string? name) =>
        !string.IsNullOrEmpty(name) && name.Length <= MaxNameLength && name is not ("." or "..") && !name.Any(c => char.IsControl(c) || c is '/' or '\\');
}
