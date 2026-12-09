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

    public const int DefaultKeepSeconds = 300, DefaultMaxSessions = 8;

    public static IReadOnlyList<SettingRule> All { get; } =
    [
        SettingRule.Int(KeepSeconds, SettingScope.Instance, 0, ScreenRelay.MaxKeepSeconds),
        SettingRule.Int(MaxSessions, SettingScope.Instance, 1, 64),
        SettingRule.Bool(RdpGfx, SettingScope.Instance),
        SettingRule.Text(DriveRoot, SettingScope.Instance, 200),
        SettingRule.Bool(TerminalUpload, SettingScope.Instance),
    ];

    /// <summary>The fields of the settings card, in the order shown.</summary>
    public static IReadOnlyList<SettingField> Fields { get; } =
    [
        SettingField.Number(KeepSeconds, "rs.set.keep", 0, ScreenRelay.MaxKeepSeconds, DefaultKeepSeconds, "rs.set.keep_hint"),
        SettingField.Number(MaxSessions, "rs.set.max", 1, 64, DefaultMaxSessions, "rs.set.max_hint"),
        SettingField.Switch(RdpGfx, "rs.set.gfx", false, "rs.set.gfx_hint"),
        SettingField.Text(DriveRoot, "rs.set.drive", 200, "", "rs.set.drive_hint"),
        SettingField.Switch(TerminalUpload, "rs.set.upload", false, "rs.set.upload_hint"),
    ];
}
