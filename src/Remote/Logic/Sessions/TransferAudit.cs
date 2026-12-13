using System.Threading.Channels;
using Base.Accounts;
using Remote.Integrations;

namespace Remote.Sessions;

/// <summary>
/// The audit log of the transfers of files and pictures (docs/PARITY-0.37.md, "Audit log of transfers"; JulOS 0.37 had <c>FileAuditStore</c>): every transfer between a device and a machine writes one line into the history of the person's account
/// (<see cref="AuditStore"/> of the base, AUTH-10: who, what, when, from where), through the same table as every other event, no table of its own. The event is <see cref="Upload"/> (device to machine) or <see cref="Download"/> (machine to device); the
/// detail holds the connection, the number of files, the bytes, the way and the result as words: <c>conn=&lt;guid&gt; files=3 bytes=1234 via=clipboard result=ok</c>. Never a file name, a path or a content. The newest 2000 lines of the history stay (the base's trim).
/// A line is written without waiting for it: the engine calls from a reading thread, and a transfer must not wait for the database; a failed write is logged and nothing else.
/// </summary>
public sealed class TransferAudit(AuditStore audit, ILogger<TransferAudit> log)
{
    public const string Upload = "remote.upload", Download = "remote.download";

    private static readonly HashSet<string> Results = ["ok", "cancelled", "failed", "too_big", "not_allowed", "no_clipboard", "stepup", "off", "busy", "bad_dir", "bad_name", "exists", "too_large"];

    /// <summary>The event of a direction.</summary>
    public static string EventOf(TransferDirection direction) => direction == TransferDirection.Up ? Upload : Download;

    /// <summary>The detail of the line: words and numbers only (a result is a short code, a way is a fixed word).</summary>
    public static string Detail(TransferRecord r)
    {
        var conn = r.ConnectionId == Guid.Empty ? "none" : r.ConnectionId.ToString("D");
        var via = r.Via is "sftp" ? "sftp" : "clipboard";
        var result = Results.Contains(r.Result) ? r.Result : "failed";   // a word of the fixed list: free text (it could carry a name) never reaches the log
        return $"conn={conn} files={Math.Max(0, r.Files)} bytes={Math.Max(0, r.Bytes)} via={via} result={result}{(r.Count > 1 ? $" n={r.Count}" : "")}";
    }

    /// <summary>Writes the line of one transfer (awaited): for the person <paramref name="userName"/> from the address <paramref name="ip"/>.</summary>
    public Task WriteAsync(string userName, string? ip, TransferRecord record, CancellationToken ct = default) =>
        audit.AddAsync(userName, EventOf(record.Direction), ip, Detail(record), ct);

    private const int QueueSize = 256;
    private readonly Channel<(string User, string? Ip, TransferRecord Record)> _queue = Channel.CreateBounded<(string, string?, TransferRecord)>(new BoundedChannelOptions(QueueSize) { FullMode = BoundedChannelFullMode.Wait, SingleReader = true });
    private readonly object _gate = new();
    private Task? _writer;
    private long _lastDropLog;

    /// <summary>The call a door gives the engine for the browser that is attached now: it queues the line and never throws or waits. One writer takes the lines in turn; when the queue is full the line is dropped with a log line (a flood cannot grow memory or crowd out the database).</summary>
    public Action<TransferRecord> For(string userName, string? ip) => record =>
    {
        lock (_gate) { _writer ??= Task.Run(WriteLoopAsync); }
        if (!_queue.Writer.TryWrite((userName, ip, record)) && Environment.TickCount64 - Interlocked.Read(ref _lastDropLog) > 10_000)
        {
            Interlocked.Exchange(ref _lastDropLog, Environment.TickCount64);
            log.LogWarning("The audit queue of the transfers is full: lines are dropped");
        }
    };

    private async Task WriteLoopAsync()
    {
        await foreach (var (user, ip, record) in _queue.Reader.ReadAllAsync().ConfigureAwait(false))
        {
            try { await WriteAsync(user, ip, record).ConfigureAwait(false); }
            catch (Exception e) { log.LogWarning(e, "The audit line of a transfer could not be written"); }
        }
    }
}
