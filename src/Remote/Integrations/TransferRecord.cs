namespace Remote.Integrations;

/// <summary>Which way a transfer went: <see cref="Up"/> from the device (browser) to the machine, <see cref="Down"/> from the machine to the device.</summary>
public enum TransferDirection
{
    Up,
    Down,
}

/// <summary>
/// What the audit log keeps of a transfer of files or a picture (docs/PARITY-0.37.md, "Audit log of transfers"): the direction, the connection, how many files, how many bytes and how it ended. Never a name, a path or a content. Result is a short
/// word: ok, cancelled, failed, too_big, not_allowed, no_clipboard, stepup, off. Via is the way: clipboard (RDP, VNC) or sftp (a terminal). The connection is empty (<see cref="Guid.Empty"/>) for a session that has none saved (quick connect).
/// </summary>
public sealed record TransferRecord(TransferDirection Direction, Guid ConnectionId, int Files, long Bytes, string Result, string Via = "clipboard");
