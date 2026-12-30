using System.Collections.Concurrent;
using System.Security.Cryptography;

namespace Remote.Integrations;

/// <summary>
/// Einmal-Tickets fuer WebSockets. Der Browser holt per API ein Ticket (mit den Verbindungsdaten, auch dem getippten Passwort) und
/// oeffnet damit den WebSocket. Das Ticket liegt nur im Speicher, gilt 30 Sekunden, genau einmal und nur fuer denselben Benutzer.
/// </summary>
/// <param name="dropped">Called with the payload of a ticket that goes without being redeemed (expired in <see cref="Sweep"/>, or refused in <see cref="Take"/>), so a payload that holds something can free it.</param>
public class Tickets<T>(TimeProvider time, Action<T>? dropped = null) where T : class
{
    public static readonly TimeSpan Lifetime = TimeSpan.FromSeconds(30);
    public const int MaxPerUser = 20;

    private sealed record Entry(Guid UserId, Guid Session, T Payload, DateTimeOffset Expires);
    private readonly ConcurrentDictionary<string, Entry> _tickets = new(StringComparer.Ordinal);

    /// <param name="lifetime">Kuerzer als die Standarddauer, wenn das Ticket etwas Empfindlicheres oeffnet (ohne Angabe <see cref="Lifetime"/>).</param>
    /// <param name="session">Die Sitzung der App (des Browsers), die das Ticket geholt hat; mit ihr gebunden, loest nur sie es ein (Guid.Empty: an keine Sitzung gebunden).</param>
    /// <returns>Das Ticket, oder null wenn der Benutzer zu viele offene hat.</returns>
    public string? Create(Guid userId, T payload, TimeSpan? lifetime = null, Guid session = default)
    {
        Sweep();
        if (_tickets.Values.Count(e => e.UserId == userId) >= MaxPerUser) return null;
        var ticket = Convert.ToBase64String(RandomNumberGenerator.GetBytes(16)).TrimEnd('=').Replace('+', '-').Replace('/', '_');
        _tickets[ticket] = new Entry(userId, session, payload, time.GetUtcNow() + (lifetime ?? Lifetime));
        return ticket;
    }

    /// <summary>Loest das Ticket ein und loescht es dabei. Ein zweiter Versuch, ein fremder Benutzer oder Ablauf ergeben null.</summary>
    public T? Take(string ticket, Guid userId, Guid session = default)
    {
        if (!_tickets.TryRemove(ticket, out var e)) return null;
        if (e.UserId == userId && (e.Session == Guid.Empty || e.Session == session) && e.Expires > time.GetUtcNow()) return e.Payload;
        dropped?.Invoke(e.Payload);
        return null;
    }

    /// <summary>Takes away the person's tickets that wait.</summary>
    public void DropOf(Guid userId)
    {
        foreach (var (key, e) in _tickets)
            if (e.UserId == userId && _tickets.TryRemove(key, out var gone)) dropped?.Invoke(gone.Payload);
    }

    public int Sweep()
    {
        var now = time.GetUtcNow();
        var n = 0;
        foreach (var (key, e) in _tickets)
        {
            if (e.Expires > now || !_tickets.TryRemove(key, out var gone)) continue;
            dropped?.Invoke(gone.Payload);
            n++;
        }
        return n;
    }
}
