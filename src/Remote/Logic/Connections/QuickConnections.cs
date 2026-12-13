namespace Remote.Connections;

/// <summary>
/// The connections of "quick connect" (<see cref="QuickConnect"/>): a target and its login that the person typed to connect once, without saving. They live in the memory of the server only (never in the vault, never in the database, never in a log):
/// each belongs to the person who made it (by their JulOS sub), is used by the session pages like a saved connection (the session reads it by its id), and is forgotten after <see cref="Life"/> without use and when the server restarts.
/// At most <see cref="MaxPerPerson"/> a person; the oldest goes first.
/// </summary>
public sealed class QuickConnections(TimeProvider? time = null)
{
    public static readonly TimeSpan Life = TimeSpan.FromHours(4);
    public const int MaxPerPerson = 10;

    private sealed record Entry(StoredConnection Stored, DateTimeOffset Made, DateTimeOffset Seen);

    private readonly Dictionary<(string Sub, Guid Id), Entry> _items = [];
    private readonly Lock _gate = new();
    private readonly TimeProvider _time = time ?? TimeProvider.System;

    public int Count { get { lock (_gate) return _items.Count; } }

    /// <summary>
    /// Keeps a connection for the person and returns the id it is kept under. The same person posting the same kind, address, port and user again (a reload, a double click) gets the entry they have, with the login replaced by the new one; no duplicate.
    /// When the person has <see cref="MaxPerPerson"/>, the one seen least recently goes.
    /// </summary>
    public Guid Add(string sub, StoredConnection stored)
    {
        lock (_gate)
        {
            Sweep();
            var now = _time.GetUtcNow();
            var c = stored.Connection;
            var same = _items.Where(i => i.Key.Sub == sub && SameTarget(i.Value.Stored.Connection, c)).Select(i => (Guid?)i.Key.Id).FirstOrDefault();
            if (same is { } id)
            {
                var old = _items[(sub, id)];
                _items[(sub, id)] = old with { Stored = stored with { Connection = c with { Id = id, HostKey = old.Stored.Connection.HostKey, CertFingerprint = old.Stored.Connection.CertFingerprint } }, Seen = now };
                return id;
            }
            var mine = _items.Where(i => i.Key.Sub == sub).ToList();
            if (mine.Count >= MaxPerPerson) _items.Remove(mine.OrderBy(i => i.Value.Seen).First().Key);
            _items[(sub, c.Id)] = new Entry(stored, now, now);
            return c.Id;
        }
    }

    private static bool SameTarget(Connection a, Connection b) =>
        a.Kind == b.Kind && string.Equals(a.Address, b.Address, StringComparison.OrdinalIgnoreCase) && a.Port == b.Port && a.User == b.User;

    /// <summary>The connection of this person, with the time it was made; null when it is not there, expired, or another person's (the key holds the sub, so another's id is not found).</summary>
    public (StoredConnection Stored, DateTimeOffset Made)? Get(string sub, Guid id)
    {
        lock (_gate)
        {
            Sweep();                                                  // every access forgets what is expired, so a login never outlives its time
            if (!_items.TryGetValue((sub, id), out var e)) return null;
            var now = _time.GetUtcNow();
            _items[(sub, id)] = e with { Seen = now };
            return (e.Stored, e.Made);
        }
    }

    /// <summary>Replaces what a session changed about a connection (the trust at its first use, a setting); false when it is not there.</summary>
    public bool Replace(string sub, Guid id, StoredConnection stored)
    {
        lock (_gate)
        {
            Sweep();
            if (!_items.TryGetValue((sub, id), out var e)) return false;
            _items[(sub, id)] = e with { Seen = _time.GetUtcNow(), Stored = stored with { Connection = stored.Connection with { Id = id } } };
            return true;
        }
    }

    private void Sweep()
    {
        var now = _time.GetUtcNow();
        foreach (var key in _items.Where(i => now - i.Value.Seen > Life).Select(i => i.Key).ToList()) _items.Remove(key);
    }
}
