using System.Collections.Concurrent;
using Remote.Integrations.JulOs;

namespace Remote.Connections;

/// <summary>
/// The last list each person got from JulOS (docs/DECISIONS.md 52): while JulOS does not answer for a moment (it starts anew), the start page shows this one with a small line and not an empty page. Only in the memory of the server,
/// without a secret (a <see cref="ConnectionRow"/> has none), for the same person and the same JulOS; gone with a restart. A person JulOS refuses does not get it.
/// </summary>
public sealed class LastKnownLists
{
    private const int MaxPersons = 200;
    private readonly ConcurrentDictionary<(string Hub, string Sub, Guid User), ConnectionList> _lists = new();

    private static (string, string, Guid) KeyOf(JulOsAccess a) => (a.BaseUrl, a.Sub, a.UserId);

    /// <summary>Failures that pass by themselves; the others (a refused key, an unknown person) say that the list is not this person's to see now.</summary>
    public static bool Passing(DoorFailure failure) => failure is DoorFailure.Unavailable or DoorFailure.Busy or DoorFailure.BadExchange;

    public void Keep(JulOsAccess access, ConnectionList list)
    {
        if (access.IsOwn) return;
        if (_lists.Count >= MaxPersons && !_lists.ContainsKey(KeyOf(access))) _lists.Clear();
        _lists[KeyOf(access)] = list;
    }

    /// <summary>What was known last, with the reason; whether an agent is online is not known now. <paramref name="here"/>: the person's own connections, read just now. Null: nothing is known, or the failure does not pass by itself.</summary>
    public ConnectionList? Get(JulOsAccess access, DoorFailure failure, IReadOnlyList<ConnectionRow>? here = null)
    {
        if (access.IsOwn) return null;
        if (!Passing(failure)) { _lists.TryRemove(KeyOf(access), out _); return null; }
        if (!_lists.TryGetValue(KeyOf(access), out var last)) return null;
        var rows = last.Connections.Select(r => here?.FirstOrDefault(h => h.Connection.Id == r.Connection.Id) ?? r with { AgentOnline = null }).ToList();
        if (here is not null) rows.AddRange(here.Where(h => last.Connections.All(r => r.Connection.Id != h.Connection.Id)));
        return last with { Connections = rows, Machines = [.. last.Machines.Select(m => m with { Agent = null })], JulOsProblem = DoorErrors.Of(failure).Code, LastKnown = true };
    }

    public void Remove(JulOsAccess access, Guid id)
    {
        if (_lists.TryGetValue(KeyOf(access), out var last)) _lists[KeyOf(access)] = last with { Connections = [.. last.Connections.Where(r => r.Connection.Id != id)] };
    }
}
