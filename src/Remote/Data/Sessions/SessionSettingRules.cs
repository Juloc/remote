using Base.Web.Net;
using Base.Web.Settings;
using Remote.Integrations.Display;

namespace Remote.Sessions;

/// <summary>
/// The settings of the sessions (OPS-03), one for each switch the old JulOS read from its environment. They are for the installation (the administrator); a change holds for every session opened from then on
/// (the value is read again at most every few seconds, <see cref="SessionSettings"/>). Sessions that are open keep what they began with.
/// </summary>
public static class SessionSettingRules
{
    /// <summary>How long a desktop session lives on without a browser, in seconds (0: not at all).</summary>
    public const string KeepSeconds = "remote.keep_seconds";

    /// <summary>How many sessions of all kinds one person may have open together.</summary>
    public const string MaxSessions = "remote.max_sessions";

    /// <summary>Whether the H.264 pictures of an RDP server are passed through as they are (RDPGFX).</summary>
    public const string RdpGfx = "remote.rdp_gfx";

    /// <summary>The one folder of this server that a connection may share as a drive (an absolute path; empty: no sharing).</summary>
    public const string DriveRoot = "remote.drive_root";

    /// <summary>Whether a file may be put on the host of a terminal session (a pasted or dropped file, SFTP on the login of the session). Off until the administrator turns it on.</summary>
    public const string TerminalUpload = "remote.terminal_upload";

    /// <summary>Networks that connections may reach although they lie in the server's own networks (decision 24): one name of a machine, network or address per line (<c>office-pc</c>, <c>192.0.2.0/24</c>), read by <see cref="OwnTargets"/>. Empty: none.</summary>
    public const string OwnNetworks = "remote.own_networks";

    /// <summary>At most this many lines.</summary>
    public const int MostOwnTargets = 50;

    /// <summary>The code a wrong list stands under at its field (<c>form.error.own_networks</c>); the wrong entries are named beside it by the page.</summary>
    public const string WrongOwnNetworks = "own_networks";

    /// <summary>How much one copy from server to server may move in all, in MB.</summary>
    public const string CopyMaxMb = "remote.copy_max_mb";

    public const int DefaultCopyMaxMb = 10 * 1024, LargestCopyMaxMb = 1024 * 1024;

    public const int DefaultKeepSeconds = 300, DefaultMaxSessions = 8;

    public static IReadOnlyList<SettingRule> All { get; } =
    [
        SettingRule.Int(KeepSeconds, SettingScope.Instance, 0, ScreenRelay.MaxKeepSeconds),
        SettingRule.Int(MaxSessions, SettingScope.Instance, 1, 64),
        SettingRule.Bool(RdpGfx, SettingScope.Instance),
        SettingRule.Text(DriveRoot, SettingScope.Instance, 200),
        SettingRule.Bool(TerminalUpload, SettingScope.Instance),
        SettingRule.Int(CopyMaxMb, SettingScope.Instance, 1, LargestCopyMaxMb),
        OwnNetworksRule(),
    ];

    /// <summary>
    /// The list is checked as a whole, the way it is read back (<c>SessionSettings</c>): the shape and the length of the items by the base's text list, then all of them by <see cref="OwnTargets.Parse"/>,
    /// which also holds the cap of 50 networks over all items (an item may carry several). So a saved list always parses at read time.
    /// </summary>
    private static SettingRule OwnNetworksRule()
    {
        var shape = SettingRule.TextList(OwnNetworks, SettingScope.Instance, MostOwnTargets, 100);
        return shape with
        {
            Normalize = v =>
            {
                if (shape.Normalize(v) is not { } stored) return null;
                var lines = System.Text.Json.JsonSerializer.Deserialize<string[]>(stored) ?? [];
                return OwnTargets.Parse(lines).Ok ? stored : null;
            },
        };
    }

    /// <summary>The fields of the settings card, in the order shown.</summary>
    public static IReadOnlyList<SettingField> Fields { get; } =
    [
        SettingField.Number(KeepSeconds, "rs.set.keep", 0, ScreenRelay.MaxKeepSeconds, DefaultKeepSeconds, "rs.set.keep_hint"),
        SettingField.Number(MaxSessions, "rs.set.max", 1, 64, DefaultMaxSessions, "rs.set.max_hint"),
        SettingField.Switch(RdpGfx, "rs.set.gfx", false, "rs.set.gfx_hint"),
        SettingField.Text(DriveRoot, "rs.set.drive", 200, "", "rs.set.drive_hint"),
        SettingField.Switch(TerminalUpload, "rs.set.upload", false, "rs.set.upload_hint"),
        SettingField.Number(CopyMaxMb, "rs.set.copy_max", 1, LargestCopyMaxMb, DefaultCopyMaxMb, "rs.set.copy_max_hint"),
    ];

    /// <summary>The network card: what a connection may reach although the server itself sits there.</summary>
    public static IReadOnlyList<SettingField> NetworkFields { get; } = [SettingField.List(OwnNetworks, "rs.set.own", MostOwnTargets, 100, "rs.set.own_hint")];
}
