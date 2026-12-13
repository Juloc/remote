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
public sealed record TransferRecord(TransferDirection Direction, Guid ConnectionId, int Files, long Bytes, string Result, string Via = "clipboard", int Count = 1);

/// <summary>
/// Keeps a client that is refused again and again from filling the history: a refusal is written at once the first time and then at most once a minute, with the number of refusals it stands for (<see cref="TransferRecord.Count"/>).
/// One per socket; the bridge and the terminal receiver call from one thread at a time, the lock is for the idle timer.
/// </summary>
public sealed class RefusalThrottle(long minutes = 60_000)
{
    private readonly object _gate = new();
    private long _last = long.MinValue;
    private int _held;

    /// <summary>The record to write for this refusal, or null when it is only counted.</summary>
    public TransferRecord? Take(TransferRecord refusal, long now)
    {
        lock (_gate)
        {
            _held++;
            if (_last != long.MinValue && now - _last < minutes)
            {
                return null;
            }

            var count = _held;
            (_last, _held) = (now, 0);
            return refusal with { Count = count };
        }
    }
}
