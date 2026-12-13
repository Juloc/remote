using Microsoft.Extensions.Logging;

namespace Remote.Integrations.Display.Rdp.Drive;

/// <summary>
/// Der eine Ordner des Servers, der als Laufwerk in Sitzungen gereicht werden darf (Einstellung <c>REMOTE_DRIVE_ROOT</c>). Er wird beim Start geprueft und
/// aufgeloest (<see cref="DriveJail.TryCreate"/>); ist er leer, "off" oder ungueltig, gibt es keine Laufwerksfreigabe, auch wenn eine Verbindung sie
/// verlangt. Der Browser kann den Pfad weder sehen noch aendern: je Verbindung gibt es nur die Schalter "freigeben" und "schreiben".
/// </summary>
public sealed class DriveRoot
{
    private DriveRoot(string? root) => Root = root;

    /// <summary>Der echte Pfad der Wurzel, oder null (keine Freigabe).</summary>
    public string? Root { get; }

    public bool Available => Root is not null;

    public static DriveRoot Off { get; } = new(null);

    /// <summary>Liest die Einstellung; ein Fehler (Pfad fehlt, nicht absolut, "/") wird gemeldet und schaltet die Freigabe ab.</summary>
    public static DriveRoot FromSetting(string? setting, ILogger? log = null)
    {
        var jail = DriveJail.TryCreate(setting, out var error);
        if (jail is null)
        {
            if (error.Length > 0)
            {
                log?.LogWarning("Laufwerksfreigabe aus: {Reason}", error);
            }

            return Off;
        }

        log?.LogInformation("Laufwerksfreigabe vorbereitet: ein Ordner des Servers kann je Verbindung als Laufwerk gereicht werden (nur Lesen, Schreiben mit eigenem Schalter)");
        return new DriveRoot(jail.Root);
    }

    public const int MaxPersonIdLength = 64;

    /// <summary>Ist das die stabile Kennung einer Person, die als Ordnername taugt? Nur Buchstaben und Ziffern (ASCII) und "-"; sonst nie.</summary>
    public static bool IsSafePersonId(string? id) =>
        id is { Length: > 0 and <= MaxPersonIdLength } && id.All(c => char.IsAsciiLetterOrDigit(c) || c == '-') && id[0] != '-';

    /// <summary>
    /// Der eigene Ordner einer Person unterhalb der Wurzel (Entscheidung 25). Der Name ist die stabile Kennung der Person, nie ihr Anzeigename; eine Kennung mit
    /// anderen Zeichen wird abgelehnt (null). Der Ordner wird beim ersten Mal angelegt, nur fuer den Besitzer lesbar (0700). Ein Symlink an seiner Stelle wird nie
    /// verfolgt (null), ebenso eine Datei oder ein Ordner, der ausserhalb der Wurzel landen wuerde.
    /// </summary>
    public string? PersonFolder(string? personId)
    {
        if (Root is null || !IsSafePersonId(personId) || !OperatingSystem.IsLinux())
        {
            return null;
        }

        var jail = DriveJail.TryCreate(Root, out _);
        if (jail is null || !jail.TryResolve([personId!], out var path))
        {
            return null;                                // ein Symlink an der Stelle
        }

        try
        {
            if (File.Exists(path))
            {
                return null;
            }

            if (!Directory.Exists(path))
            {
                Directory.CreateDirectory(path, UnixFileMode.UserRead | UnixFileMode.UserWrite | UnixFileMode.UserExecute);
            }

            // nach dem Anlegen noch einmal: kein Symlink, und der echte Pfad ist genau dieser Ordner in der Wurzel
            if (!jail.TryResolve([personId!], out path) || DriveJail.RealPath(path) != path || !Directory.Exists(path))
            {
                return null;
            }

            File.SetUnixFileMode(path, UnixFileMode.UserRead | UnixFileMode.UserWrite | UnixFileMode.UserExecute);
            return path;
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            return null;
        }
    }

    /// <summary>Das Laufwerk fuer eine Verbindung einer Person: ihr eigener Ordner, nie die Wurzel. null, wenn es keine Wurzel gibt oder die Kennung/der Ordner abgelehnt wird.</summary>
    public SharedDrive? For(string? personId, bool writable) => PersonFolder(personId) is { } folder ? new SharedDrive(folder, writable) : null;
}
