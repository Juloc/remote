using System.Collections.Concurrent;

namespace Remote.Integrations;

/// <summary>One stop signal per person for what runs inside a request (downloads and uploads): <see cref="End"/> cancels what runs now; a later request gets a fresh one.</summary>
public sealed class PersonStops
{
    private readonly ConcurrentDictionary<Guid, CancellationTokenSource> _stops = new();

    public CancellationToken Of(Guid person) => _stops.GetOrAdd(person, _ => new CancellationTokenSource()).Token;

    public void End(Guid person)
    {
        if (_stops.TryRemove(person, out var stop)) _ = stop.CancelAsync();       // cancelled at once; what listens runs beside the caller
    }
}
