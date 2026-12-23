using System.Text.RegularExpressions;

namespace Remote.Connections;

/// <summary>The fixed values and patterns a connection is checked against (carried over from the old connections of JulOS).</summary>
public static partial class ConnectionRules
{
    /// <summary>Most connections a person saves (the vault holds 500 entries per app; 50 are plenty for a person).</summary>
    public const int MaxPerPerson = 50;

    public const int MaxName = 60, MaxNotes = 500, MaxUser = 64, MaxPassword = 256, MaxKey = 16 * 1024, MaxFolder = 60, MaxPosition = 9999;

    /// <summary>The icons a connection may choose (names of the base's icon sprite); empty means the icon of its kind.</summary>
    public static readonly string[] Icons = ["monitor", "laptop", "terminal", "globe", "folder", "cpu", "database", "bot", "star", "home", "cloud", "disk", "phone", "shield", "key", "bolt"];

    /// <summary>The colours of a machine's mark: the base's category colours cat-0 to cat-9.</summary>
    public static readonly string[] Colours = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"];

    public static string ColourOf(string? text) => text is not null && Colours.Contains(text, StringComparer.Ordinal) ? text : "";

    /// <summary>A label: at most two visible characters, no control character; else empty.</summary>
    public static string LabelOf(string? text)
    {
        var label = (text ?? "").Trim();
        if (label.Length is 0 or > 8 || label.Any(char.IsControl)) return "";
        return new System.Globalization.StringInfo(label).LengthInTextElements <= 2 ? label : "";
    }

    public const string DefaultLayout = "de";

    /// <summary>The keyboard layouts an RDP connection may report to the target.</summary>
    public static readonly string[] Layouts = ["de", "de-at", "de-ch", "en-us", "en-gb", "fr", "es", "it"];

    /// <summary>Fixed resolutions of a picture connection; empty means "follows the window".</summary>
    public static readonly string[] Resolutions = ["", "1280x720", "1600x900", "1920x1080", "2560x1440"];

    /// <summary>A name or an IPv4 or IPv6 address: letters, digits, dot, dash, underscore, colon. No blanks, no paths.</summary>
    [GeneratedRegex(@"^[A-Za-z0-9._:\-]{1,253}$")]
    public static partial Regex Address();

    /// <summary>The name of a Windows domain: NetBIOS or DNS.</summary>
    [GeneratedRegex(@"^[A-Za-z0-9._\-]{0,64}$")]
    public static partial Regex Domain();

    /// <summary>An icon as it is kept at a connection: one of <see cref="Icons"/>, else empty (a name that is not in the list is dropped, never drawn).</summary>
    public static string IconOf(string? text) => text is not null && Icons.Contains(text, StringComparer.Ordinal) ? text : "";

    /// <summary>The id of a Vaultwarden item as it is kept at a connection: a UUID in its lower-case form, or null for anything else (an id is only a pointer, so a wrong one is dropped and never stored).</summary>
    public static string? VaultItemId(string? text) => Guid.TryParse(text, out var id) ? id.ToString("D") : null;

    /// <summary>
    /// A fingerprint of a certificate (<c>SHA256:...</c> or hexadecimal) or a host key as the terminal stores it (<c>ssh-ed25519 SHA256:...</c>, <see cref="Integrations.Ssh.SshHostKey.Id"/>):
    /// short and printable, at most one blank between the algorithm and the fingerprint.
    /// </summary>
    [GeneratedRegex(@"^(?=.{1,200}$)[A-Za-z0-9+/=:._\-]+( [A-Za-z0-9+/=:._\-]+)?$")]
    public static partial Regex Fingerprint();
}
