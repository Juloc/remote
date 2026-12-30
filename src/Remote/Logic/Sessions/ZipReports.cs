namespace Remote.Sessions;

/// <summary>How a folder download stands: "running", "done" (with what it left out) or "failed" (with the code of the reason).</summary>
public sealed record ZipReport(string State, int LeftOut = 0, int Links = 0, string? Error = null);

/// <summary>
/// The reports of the folder downloads, under a number the page chose when it started one: a download tells the page nothing by itself, so the page asks here how it went. In memory only, per person, kept
/// <see cref="Kept"/>, at most <see cref="PerPerson"/> a person; no name and no path.
/// </summary>
public sealed class ZipReports(TimeProvider time)
{
    public static readonly TimeSpan Kept = TimeSpan.FromMinutes(40);          // longer than a ZIP may run (SftpFiles.ZipMaxTime)
    public const int PerPerson = 20;

    private readonly Dictionary<(Guid User, string Id), (ZipReport Report, DateTimeOffset At)> _items = [];
    private readonly Lock _gate = new();

    /// <summary>A number a page may choose: letters, digits, - and _, 8 to 40.</summary>
    public static bool ValidId(string? id) => id is { Length: >= 8 and <= 40 } && id.All(c => char.IsAsciiLetterOrDigit(c) || c is '-' or '_');

    public void Set(Guid user, string? id, ZipReport report)
    {
        if (!ValidId(id)) return;
        lock (_gate)
        {
            var now = time.GetUtcNow();
            foreach (var old in _items.Where(i => now - i.Value.At > Kept).Select(i => i.Key).ToList()) _items.Remove(old);
            _items[(user, id!)] = (report, now);
            foreach (var extra in _items.Where(i => i.Key.User == user).OrderByDescending(i => i.Value.At).Skip(PerPerson).Select(i => i.Key).ToList()) _items.Remove(extra);
        }
    }

    /// <summary>The person's own report; another person's and an unknown number answer alike.</summary>
    public ZipReport? Find(Guid user, string id)
    {
        lock (_gate) return _items.TryGetValue((user, id), out var item) ? item.Report : null;
    }
}
